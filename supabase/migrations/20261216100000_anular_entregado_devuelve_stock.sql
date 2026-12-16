-- ----------------------------------------------------------------------------
-- Anular un pedido entregado devuelve la mercancía, y 'anulado' es definitivo
-- ----------------------------------------------------------------------------
-- Problema: anular_pedido_transaccional solo devolvía stock a
-- productos.disponible desde 'pendiente'/'despachado'. Al anular un pedido
-- ya 'entregado' se revertían pagos y factura, pero no la mercancía.
-- Además, desde el despacho se podía sacar a un pedido de 'anulado':
--   - cambiando su entrega a pendiente o rechazado;
--   - completando el despacho (volvía a 'entregado' y se cobraba);
--   - anulando el despacho (volvía a 'pendiente' con el stock ya devuelto).
--
-- 'devuelto' conserva su criterio: anularlo no devuelve stock
-- (ver 20260826110000_anular_pedido_transaccional.sql).
--
-- No corrige pedidos anulados antes de esta migración: ese stock se ajusta
-- con una toma física.
--
-- Mismos cuerpos que 20260921110000_pagos_en_pedidos_y_despachos.sql salvo
-- los bloques "NUEVO". Mismas firmas: CREATE OR REPLACE conserva los GRANT.

CREATE OR REPLACE FUNCTION anular_pedido_transaccional(
  p_pedido_id UUID,
  p_motivo TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido RECORD;
  v_detalle RECORD;
BEGIN
  IF p_motivo IS NULL OR trim(p_motivo) = '' THEN
    RAISE EXCEPTION 'Debe indicar un motivo para anular el pedido.';
  END IF;

  SELECT id, estado, vendedor_id, total_pagado INTO v_pedido
    FROM pedidos_cabecera
    WHERE id = p_pedido_id
      AND eliminado IS NULL
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pedido no existe o fue eliminado.';
  END IF;

  IF v_pedido.estado = 'anulado' THEN
    RAISE EXCEPTION 'El pedido ya está anulado.';
  END IF;

  IF NOT (
    obtener_rol_actual() IN ('gerencia', 'soporte', 'despachador')
    OR (
      obtener_rol_actual() = 'vendedor'
      AND v_pedido.estado = 'pendiente'
      AND v_pedido.vendedor_id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para anular este pedido.';
  END IF;

  -- NUEVO: 'entregado' también devuelve. 'devuelto' sigue sin devolver.
  IF v_pedido.estado IN ('pendiente', 'despachado', 'entregado') THEN
    FOR v_detalle IN
      SELECT producto_id, cantidad
        FROM pedidos_detalle
        WHERE pedido_id = p_pedido_id
        ORDER BY producto_id
    LOOP
      UPDATE productos
        SET disponible = disponible + v_detalle.cantidad,
            actualizado = NOW()
        WHERE id = v_detalle.producto_id;
    END LOOP;
  END IF;

  UPDATE pedidos_cabecera
    SET estado = 'anulado',
        notas = p_motivo,
        actualizado = NOW()
    WHERE id = p_pedido_id;

  PERFORM devolver_pagos(p_pedido_id, NULL, v_pedido.total_pagado);

  RETURN jsonb_build_object(
    'id', p_pedido_id,
    'estado', 'anulado',
    'devuelto', v_pedido.total_pagado
  );
EXCEPTION
  WHEN OTHERS THEN
    RAISE;
END;
$$;

CREATE OR REPLACE FUNCTION actualizar_estado_entrega_pedido_transaccional(
  p_despacho_pedido_id UUID,
  p_nuevo_estado_entrega TEXT,
  p_notas_entrega TEXT DEFAULT NULL,
  p_pagos JSONB DEFAULT NULL -- cobro del saldo al marcar 'entregado'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido_id UUID;
  v_estado_despacho TEXT;
  v_estado_cabecera TEXT;
  v_estado_previo TEXT;
BEGIN
  IF obtener_rol_actual() NOT IN ('despachador', 'repartidor', 'gerencia', 'soporte') THEN
    RAISE EXCEPTION 'No tienes permiso para actualizar la entrega de un pedido.';
  END IF;

  IF p_nuevo_estado_entrega NOT IN ('pendiente', 'entregado', 'rechazado') THEN
    RAISE EXCEPTION 'Estado de entrega inválido: %', p_nuevo_estado_entrega;
  END IF;

  SELECT dp.pedido_id, d.estado
    INTO v_pedido_id, v_estado_despacho
    FROM despachos_pedidos dp
    JOIN despachos d ON d.id = dp.despacho_id
    WHERE dp.id = p_despacho_pedido_id
    FOR UPDATE OF dp;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El pedido no está asignado a ningún despacho.';
  END IF;

  IF v_estado_despacho = 'anulado' THEN
    RAISE EXCEPTION 'No se puede modificar la entrega de un despacho anulado.';
  END IF;

  PERFORM set_config('app.rpc_autorizado', 'true', true);

  -- NUEVO: el pedido se bloquea y se valida para cualquier cambio, no solo
  -- al entregar: 'anulado' es definitivo (su stock y sus pagos ya volvieron).
  SELECT estado INTO v_estado_previo
    FROM pedidos_cabecera
    WHERE id = v_pedido_id
      AND eliminado IS NULL
    FOR UPDATE;

  IF v_estado_previo = 'anulado' THEN
    RAISE EXCEPTION 'El pedido está anulado; no se puede cambiar su entrega.';
  END IF;

  -- Un clic repetido sobre un pedido ya entregado no vuelve a cobrar.
  IF p_nuevo_estado_entrega = 'entregado'
     AND v_estado_previo IS DISTINCT FROM 'entregado' THEN
    PERFORM cobrar_saldo_pedido(v_pedido_id, p_pagos);
  END IF;

  UPDATE despachos_pedidos
    SET estado_entrega = p_nuevo_estado_entrega,
        notas_entrega = COALESCE(p_notas_entrega, notas_entrega)
    WHERE id = p_despacho_pedido_id;

  v_estado_cabecera := CASE p_nuevo_estado_entrega
    WHEN 'entregado' THEN 'entregado'
    WHEN 'rechazado' THEN 'devuelto'
    ELSE 'despachado'
  END;

  UPDATE pedidos_cabecera
    SET estado = v_estado_cabecera,
        fecha_entrega = CASE WHEN v_estado_cabecera = 'entregado' THEN NOW() ELSE NULL END,
        actualizado = NOW()
    WHERE id = v_pedido_id
      AND eliminado IS NULL;

  RETURN jsonb_build_object(
    'despacho_pedido_id', p_despacho_pedido_id,
    'pedido_id', v_pedido_id,
    'estado_entrega', p_nuevo_estado_entrega,
    'estado_pedido', v_estado_cabecera
  );
EXCEPTION
  WHEN OTHERS THEN
    RAISE;
END;
$$;

CREATE OR REPLACE FUNCTION actualizar_estado_despacho_transaccional(
  p_despacho_id UUID,
  p_nuevo_estado TEXT,
  -- Al completar: [{ "pedido_id": "...", "pagos": [{ "metodo_pago_id": "...", "monto": 1000 }] }, ...]
  p_pagos JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estado_actual TEXT;
  v_transiciones_validas TEXT[];
  v_pendiente RECORD;
  v_estado_pedido TEXT;
BEGIN
  IF obtener_rol_actual() NOT IN ('despachador', 'repartidor', 'gerencia', 'soporte') THEN
    RAISE EXCEPTION 'No tienes permiso para cambiar el estado de un despacho.';
  END IF;

  PERFORM set_config('app.rpc_autorizado', 'true', true);

  SELECT estado INTO v_estado_actual
    FROM despachos
    WHERE id = p_despacho_id
      AND eliminado IS NULL
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El despacho no existe o fue eliminado.';
  END IF;

  v_transiciones_validas := CASE v_estado_actual
    WHEN 'creado' THEN ARRAY['en_ruta', 'anulado']
    WHEN 'en_ruta' THEN ARRAY['completado', 'anulado']
    ELSE ARRAY[]::TEXT[]
  END;

  IF NOT (p_nuevo_estado = ANY(v_transiciones_validas)) THEN
    RAISE EXCEPTION 'No se puede pasar el despacho de "%" a "%".', v_estado_actual, p_nuevo_estado;
  END IF;

  UPDATE despachos
    SET estado = p_nuevo_estado, actualizado_en = NOW()
    WHERE id = p_despacho_id;

  IF p_nuevo_estado = 'completado' THEN
    -- Cobra el saldo de cada pedido que pasa a entregado en este acto
    -- (orden estable por pedido para evitar bloqueos cruzados).
    FOR v_pendiente IN
      SELECT dp.pedido_id
        FROM despachos_pedidos dp
        JOIN pedidos_cabecera pc ON pc.id = dp.pedido_id
        WHERE dp.despacho_id = p_despacho_id
          AND dp.estado_entrega = 'pendiente'
          AND pc.eliminado IS NULL
        ORDER BY dp.pedido_id
    LOOP
      SELECT estado INTO v_estado_pedido
        FROM pedidos_cabecera
        WHERE id = v_pendiente.pedido_id
        FOR UPDATE;

      -- NUEVO: un pedido anulado no se cobra ni se entrega.
      CONTINUE WHEN v_estado_pedido = 'anulado';

      PERFORM cobrar_saldo_pedido(
        v_pendiente.pedido_id,
        (
          SELECT e->'pagos'
            FROM jsonb_array_elements(COALESCE(p_pagos, '[]'::JSONB)) e
            WHERE e->>'pedido_id' = v_pendiente.pedido_id::TEXT
            LIMIT 1
        )
      );
    END LOOP;

    -- NUEVO: la línea de un pedido anulado se cierra como 'rechazado'.
    UPDATE despachos_pedidos dp
      SET estado_entrega = CASE WHEN pc.estado = 'anulado' THEN 'rechazado' ELSE 'entregado' END
      FROM pedidos_cabecera pc
      WHERE pc.id = dp.pedido_id
        AND dp.despacho_id = p_despacho_id
        AND dp.estado_entrega = 'pendiente';

    UPDATE pedidos_cabecera pc
      SET estado = 'entregado',
          fecha_entrega = NOW(),
          actualizado = NOW()
      FROM despachos_pedidos dp
      WHERE dp.despacho_id = p_despacho_id
        AND dp.pedido_id = pc.id
        AND dp.estado_entrega = 'entregado'
        AND pc.estado <> 'anulado' -- NUEVO
        AND pc.eliminado IS NULL;

  ELSIF p_nuevo_estado = 'anulado' THEN
    UPDATE pedidos_cabecera pc
      SET estado = 'pendiente', actualizado = NOW()
      FROM despachos_pedidos dp
      WHERE dp.despacho_id = p_despacho_id
        AND dp.pedido_id = pc.id
        AND dp.estado_entrega = 'pendiente'
        AND pc.estado <> 'anulado' -- NUEVO
        AND pc.eliminado IS NULL;
  END IF;

  RETURN jsonb_build_object('id', p_despacho_id, 'estado', p_nuevo_estado);
EXCEPTION
  WHEN OTHERS THEN
    RAISE;
END;
$$;

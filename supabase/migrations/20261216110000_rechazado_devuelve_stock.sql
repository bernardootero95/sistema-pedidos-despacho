-- ----------------------------------------------------------------------------
-- Un pedido rechazado en la entrega devuelve la mercancía al inventario
-- ----------------------------------------------------------------------------
-- Cambia el criterio de 'devuelto': antes no sumaba a productos.disponible
-- (se esperaba que lo corrigiera la carga de Excel). Ahora:
--   - rechazar (entregado/despachado -> devuelto) suma el stock;
--   - quitar el rechazo lo vuelve a descontar, si alcanza;
--   - anular un 'devuelto' no suma nada, porque ya volvió al rechazarlo
--     (anular_pedido_transaccional queda igual).
--
-- Los pedidos que ya estaban en 'devuelto' al aplicar esta migración no
-- devolvieron su stock: se corrigen con
-- supabase/correcciones/stock_no_devuelto.sql, justo después de aplicarla.
--
-- Mismo cuerpo que 20261216100000 salvo el bloque "NUEVO". Misma firma.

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
  v_detalle RECORD;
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

  -- El pedido se bloquea y se valida para cualquier cambio, no solo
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

  -- NUEVO: rechazar devuelve la mercancía al disponible; corregir un
  -- rechazo (a pendiente o entregado) la vuelve a descontar.
  IF (v_estado_previo = 'devuelto') <> (v_estado_cabecera = 'devuelto') THEN
    FOR v_detalle IN
      SELECT pd.producto_id, pd.cantidad, p.nombre, p.disponible
        FROM pedidos_detalle pd
        JOIN productos p ON p.id = pd.producto_id
        WHERE pd.pedido_id = v_pedido_id
        ORDER BY pd.producto_id
        FOR UPDATE OF p
    LOOP
      IF v_estado_cabecera <> 'devuelto' AND v_detalle.disponible < v_detalle.cantidad THEN
        RAISE EXCEPTION 'No se puede quitar el rechazo: stock insuficiente para "%". Disponible: %',
          v_detalle.nombre, v_detalle.disponible;
      END IF;

      UPDATE productos
        SET disponible = disponible
              + CASE WHEN v_estado_cabecera = 'devuelto' THEN v_detalle.cantidad ELSE -v_detalle.cantidad END,
            actualizado = NOW()
        WHERE id = v_detalle.producto_id;
    END LOOP;
  END IF;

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

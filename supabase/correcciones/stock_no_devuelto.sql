-- ----------------------------------------------------------------------------
-- Corrección única: stock de pedidos anulados o rechazados que nunca volvió
-- ----------------------------------------------------------------------------
-- No es una migración: se ejecuta UNA vez por empresa, justo después de
-- aplicar 20261216100000 y 20261216110000, con las fechas de esa empresa.
--
--   v_corte: última carga que reescribió el stock (Excel o inventario
--            inicial). Lo anulado antes ya quedó corregido por esa carga.
--   v_hasta: momento en que se aplicaron las migraciones. Desde ahí las
--            funciones ya mueven el stock correctamente.
--
-- Reconstruye cada pedido con `auditoria`. Antes de las migraciones el stock
-- solo volvía al anular desde 'pendiente'/'despachado'. Lo que falta es:
--   (1 si terminó anulado/devuelto, 0 si no) - veces que sí volvió.
-- Da -1 en un pedido anulado que después revivió como entregado: ahí se resta.
--
-- Todo o nada: falla si algún disponible quedaría negativo o si ya se ejecutó.
-- Deja una fila por producto en `auditoria` con el motivo.
DO $$
DECLARE
  v_corte TIMESTAMPTZ := NULL; -- COMPLETAR
  v_hasta TIMESTAMPTZ := NULL; -- COMPLETAR
  v_motivo CONSTANT TEXT := 'correccion_stock_no_devuelto';
  v_ajuste RECORD;
  v_antes NUMERIC;
BEGIN
  IF v_corte IS NULL OR v_hasta IS NULL THEN
    RAISE EXCEPTION 'Completa v_corte y v_hasta antes de ejecutar.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_motivo));

  IF EXISTS (
    SELECT 1 FROM auditoria WHERE tabla = 'productos' AND datos_nuevos->>'motivo' = v_motivo
  ) THEN
    RAISE EXCEPTION 'Esta corrección ya se ejecutó.';
  END IF;

  FOR v_ajuste IN
    WITH cambios AS (
      SELECT registro_id, id, creado,
             datos_anteriores->>'estado' AS antes,
             datos_nuevos->>'estado' AS despues
        FROM auditoria
        WHERE tabla = 'pedidos_cabecera'
          AND creado <= v_hasta
          AND datos_anteriores->>'estado' IS DISTINCT FROM datos_nuevos->>'estado'
    ),
    pedidos AS (
      SELECT registro_id::UUID AS pedido_id,
             (ARRAY_AGG(despues ORDER BY id DESC))[1] AS estado_final,
             COUNT(*) FILTER (
               WHERE despues = 'anulado' AND antes IN ('pendiente', 'despachado')
             ) AS devoluciones,
             MIN(creado) FILTER (WHERE despues IN ('anulado', 'devuelto')) AS primera_salida
        FROM cambios
        GROUP BY registro_id
    ),
    faltantes AS (
      SELECT pedido_id,
             (CASE WHEN estado_final IN ('anulado', 'devuelto') THEN 1 ELSE 0 END)
               - devoluciones AS veces
        FROM pedidos
        WHERE primera_salida > v_corte
    )
    SELECT d.producto_id, SUM(d.cantidad * f.veces) AS delta
      FROM faltantes f
      JOIN pedidos_detalle d ON d.pedido_id = f.pedido_id
      WHERE f.veces <> 0
      GROUP BY d.producto_id
      HAVING SUM(d.cantidad * f.veces) <> 0
      ORDER BY d.producto_id
  LOOP
    SELECT disponible INTO v_antes
      FROM productos WHERE id = v_ajuste.producto_id FOR UPDATE;

    IF v_antes + v_ajuste.delta < 0 THEN
      RAISE EXCEPTION 'El producto % quedaría con disponible negativo.', v_ajuste.producto_id;
    END IF;

    UPDATE productos
      SET disponible = disponible + v_ajuste.delta, actualizado = NOW()
      WHERE id = v_ajuste.producto_id;

    INSERT INTO auditoria (tabla, operacion, registro_id, datos_anteriores, datos_nuevos)
    VALUES (
      'productos', 'UPDATE', v_ajuste.producto_id::TEXT,
      jsonb_build_object('disponible', v_antes),
      jsonb_build_object(
        'disponible', v_antes + v_ajuste.delta, 'delta', v_ajuste.delta, 'motivo', v_motivo
      )
    );
  END LOOP;
END;
$$;

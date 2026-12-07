-- ============================================================================
-- Vista de la cola de facturación electrónica (IngeFact)
-- ============================================================================
-- Soporte/gerencia necesitan ver de un vistazo qué facturas está resolviendo
-- el sistema solo y cuáles toca enviar o anular a mano. La clasificación vive
-- aquí (una sola regla para el resumen y el listado), con los mismos plazos
-- que la Edge Function enviar-factura-ingefact (10 reintentos, operación
-- abandonada a los 10 minutos):
--
--   atencion    → requiere acción manual: error que la cola no reintenta,
--                 reintentos agotados, operación abandonada, o factura
--                 vigente de un pedido que ya no está entregado.
--   en_cola     → la cola automática lo resolverá: encolado, en curso
--                 reciente, o error de «envío en curso» con reintentos.
--   limite      → la emisión automática lo saltó por el límite de
--                 facturación (decisión del negocio, no un error).
--   sin_intento → entregado sin factura y sin ningún intento (facturación
--                 automática apagada en su momento, o pedidos anteriores).
--
-- SECURITY DEFINER para sumar el consumo del límite
-- (total_facturado_periodo_ingefact es solo de service_role); por eso valida
-- el rol explícitamente. Una sola consulta: la CTE se materializa una vez y
-- de ella salen el resumen, el total filtrado y la página.
-- ============================================================================

CREATE OR REPLACE FUNCTION obtener_cola_facturacion_ingefact(
  p_categoria TEXT DEFAULT 'atencion',
  p_busqueda TEXT DEFAULT NULL,
  p_limite INT DEFAULT 10,
  p_desplazamiento INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_config RECORD;
  v_busqueda TEXT := NULLIF(btrim(p_busqueda), '');
  v_consumido NUMERIC;
  v_resultado JSONB;
BEGIN
  IF (SELECT obtener_rol_actual()) NOT IN ('soporte', 'gerencia') THEN
    RAISE EXCEPTION 'No tienes permiso para ver la cola de facturación.';
  END IF;

  IF p_categoria NOT IN ('atencion', 'en_cola', 'limite', 'sin_intento') THEN
    RAISE EXCEPTION 'Categoría de la cola de facturación no válida: %', p_categoria;
  END IF;

  SELECT facturacion_automatica_activo AS automatica,
         facturacion_limite_tipo AS limite_tipo,
         facturacion_limite_valor AS limite_valor
    INTO v_config
    FROM configuracion_sistema;

  IF v_config.limite_tipo IS NOT NULL AND v_config.limite_tipo <> 'ilimitada' THEN
    v_consumido := total_facturado_periodo_ingefact(v_config.limite_tipo);
  END IF;

  WITH cola AS MATERIALIZED (
    SELECT p.id,
           COALESCE(p.fecha_entrega, p.actualizado) AS orden,
           CASE
             -- Entregado sin factura vigente: le toca facturar.
             WHEN p.estado = 'entregado' THEN
               CASE
                 WHEN p.ingefact_estado IS NULL
                      OR p.ingefact_estado IN ('anulada', 'facturada') THEN 'sin_intento'
                 WHEN p.ingefact_estado = 'limite_alcanzado' THEN 'limite'
                 WHEN p.ingefact_estado = 'encolado'
                      AND p.ingefact_reintentos < 10 THEN 'en_cola'
                 WHEN p.ingefact_estado = 'facturando'
                      AND p.ingefact_en_curso_desde > NOW() - INTERVAL '10 minutes' THEN 'en_cola'
                 WHEN p.ingefact_estado = 'error_facturacion'
                      AND p.ingefact_reintentable
                      AND p.ingefact_reintentos < 10
                      AND v_config.automatica THEN 'en_cola'
                 ELSE 'atencion'
               END
             -- Ya no entregado con factura vigente: le toca anular.
             ELSE
               CASE
                 WHEN p.ingefact_estado = 'encolado'
                      AND p.ingefact_reintentos < 10 THEN 'en_cola'
                 WHEN p.ingefact_estado = 'anulando'
                      AND p.ingefact_en_curso_desde > NOW() - INTERVAL '10 minutes' THEN 'en_cola'
                 ELSE 'atencion'
               END
           END AS categoria
      FROM pedidos_cabecera p
     WHERE p.eliminado IS NULL
       AND (
         (p.estado = 'entregado'
          AND (p.ingefact_factura_id IS NULL OR p.ingefact_anulado_en IS NOT NULL))
         OR
         (p.estado <> 'entregado'
          AND p.ingefact_factura_id IS NOT NULL AND p.ingefact_anulado_en IS NULL)
       )
  ),
  filtrada AS MATERIALIZED (
    SELECT q.id, q.orden,
           COALESCE(NULLIF(cl.razon_social, ''),
                    concat_ws(' ', cl.primer_nombre, cl.primer_apellido)) AS cliente
      FROM cola q
      JOIN pedidos_cabecera p ON p.id = q.id
      LEFT JOIN clientes cl ON cl.id = p.cliente_id
     WHERE q.categoria = p_categoria
       AND (v_busqueda IS NULL
            OR p.numero_pedido ILIKE '%' || v_busqueda || '%'
            OR cl.razon_social ILIKE '%' || v_busqueda || '%'
            OR concat_ws(' ', cl.primer_nombre, cl.primer_apellido) ILIKE '%' || v_busqueda || '%'
            OR cl.numero_identificacion ILIKE '%' || v_busqueda || '%')
  ),
  pagina AS (
    SELECT f.id, f.orden, f.cliente
      FROM filtrada f
     ORDER BY f.orden DESC
     LIMIT GREATEST(p_limite, 1) OFFSET GREATEST(p_desplazamiento, 0)
  )
  SELECT jsonb_build_object(
    'resumen', (
      SELECT jsonb_object_agg(r.categoria, jsonb_build_object('cantidad', r.cantidad, 'monto', r.monto))
        FROM (
          SELECT cat.categoria,
                 COUNT(q.id) AS cantidad,
                 COALESCE(SUM(p.total), 0) AS monto
            FROM unnest(ARRAY['atencion', 'en_cola', 'limite', 'sin_intento']) AS cat(categoria)
            LEFT JOIN cola q ON q.categoria = cat.categoria
            LEFT JOIN pedidos_cabecera p ON p.id = q.id
           GROUP BY cat.categoria
        ) r
    ),
    'total', (SELECT COUNT(*) FROM filtrada),
    'filas', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', p.id,
               'numero_pedido', p.numero_pedido,
               'cliente', g.cliente,
               'estado', p.estado,
               'total', p.total,
               'fecha_entrega', p.fecha_entrega,
               'ingefact_estado', p.ingefact_estado,
               'ingefact_error', p.ingefact_error,
               'ingefact_reintentos', p.ingefact_reintentos,
               'ingefact_reintentable', p.ingefact_reintentable,
               'ingefact_en_curso_desde', p.ingefact_en_curso_desde,
               'ingefact_factura_id', p.ingefact_factura_id,
               'ingefact_numero_factura', p.ingefact_numero_factura,
               'ingefact_anulado_en', p.ingefact_anulado_en,
               'ingefact_numero_nota_credito', p.ingefact_numero_nota_credito,
               'ingefact_cupo_desde', p.ingefact_cupo_desde
             ) ORDER BY g.orden DESC), '[]'::jsonb)
        FROM pagina g
        JOIN pedidos_cabecera p ON p.id = g.id
    ),
    'automatica', COALESCE(v_config.automatica, false),
    'limite', jsonb_build_object(
      'tipo', v_config.limite_tipo,
      'valor', v_config.limite_valor,
      'consumido', v_consumido
    )
  )
  INTO v_resultado;

  RETURN v_resultado;
END;
$$;

REVOKE EXECUTE ON FUNCTION obtener_cola_facturacion_ingefact(TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION obtener_cola_facturacion_ingefact(TEXT, TEXT, INT, INT) TO authenticated;

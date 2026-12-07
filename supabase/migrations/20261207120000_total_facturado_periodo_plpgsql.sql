-- ============================================================================
-- total_facturado_periodo_ingefact: periodo en variables (de verdad una vez)
-- ============================================================================
-- 20261207100000 movió inicio/fin del periodo a una subconsulta en el FROM,
-- pero el planificador la aplana y sigue llamando las dos funciones por cada
-- fila de pedidos_cabecera (en LA30: 11 mil filas, ~6 llamadas por fila con
-- AT TIME ZONE → ~700 ms). En PL/pgSQL el periodo se calcula una sola vez en
-- variables y la consulta las recibe como parámetros.
--
-- Importa porque iniciar_operacion_ingefact llama esta función con el
-- advisory lock del límite tomado: con 15 entregas a la vez cada pedido hacía
-- fila ~0,7 s detrás del anterior.
-- ============================================================================

CREATE OR REPLACE FUNCTION total_facturado_periodo_ingefact(
  p_tipo TEXT,
  p_excluir_pedido UUID DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inicio TIMESTAMPTZ := inicio_periodo_facturacion(p_tipo);
  v_fin TIMESTAMPTZ := fin_periodo_facturacion(p_tipo);
BEGIN
  RETURN (
    SELECT COALESCE(SUM(COALESCE(p.ingefact_total, p.total, 0)), 0)
    FROM pedidos_cabecera p
    WHERE p.id IS DISTINCT FROM p_excluir_pedido
      AND (
        -- Cupo reservado: cuenta en el periodo de la reserva, emitida o aún
        -- pendiente de reintento.
        (p.ingefact_cupo_desde >= v_inicio
          AND p.ingefact_cupo_desde <  v_fin
          AND (
            (p.ingefact_factura_id IS NOT NULL AND p.ingefact_anulado_en IS NULL)
            OR (p.estado = 'entregado'
                AND p.eliminado IS NULL
                AND p.ingefact_estado IN ('facturando', 'error_facturacion'))
          ))
        OR
        -- Sin reserva (manual o anterior a la reserva de cupo): cuenta al emitirse.
        (p.ingefact_cupo_desde IS NULL
          AND p.ingefact_factura_id IS NOT NULL
          AND p.ingefact_anulado_en IS NULL
          AND p.ingefact_enviado_en >= v_inicio
          AND p.ingefact_enviado_en <  v_fin)
        OR
        (p.ingefact_cupo_desde IS NULL
          AND p.ingefact_estado = 'facturando'
          AND p.ingefact_en_curso_desde > NOW() - INTERVAL '10 minutes'
          AND p.ingefact_en_curso_desde >= v_inicio
          AND p.ingefact_en_curso_desde <  v_fin)
      )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) TO service_role;

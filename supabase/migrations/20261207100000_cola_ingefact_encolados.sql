-- ============================================================================
-- Facturación automática: llamadas perdidas y límite lento
-- ============================================================================
-- Visto en LA30 el 2026-12-07: al entregar un despacho de 15 pedidos a la vez,
-- 10 llamadas de pg_net a la Edge Function llegaron al timeout de 60 s sin que
-- la función alcanzara a tomar el pedido. Quedaron con ingefact_estado NULL y
-- nada los volvía a intentar. Dos causas:
--
--   1. total_facturado_periodo_ingefact tardaba ~770 ms: inicio/fin del
--      periodo son funciones con SET search_path (no se pueden inlinear) y se
--      evaluaban por cada fila, 6 veces. Como iniciar_operacion_ingefact la
--      llama con el advisory lock del límite tomado, 15 pedidos simultáneos
--      hacían fila varios segundos cada uno. Ahora el periodo se calcula una
--      sola vez.
--   2. Si la llamada se pierde antes de que la función tome el pedido, no
--      queda rastro. Ahora el trigger marca el pedido como «encolado» y la
--      cola de reintentos (reintentar_facturacion_ingefact, cada 2 min) toma
--      los encolados de más de 3 minutos. Es seguro: «encolado» quiere decir
--      que iniciar_operacion_ingefact nunca corrió, así que no se envió nada
--      a IngeFact. El candado por pedido evita doble emisión si la llamada
--      original llega tarde.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Nuevo estado
-- ----------------------------------------------------------------------------
ALTER TABLE pedidos_cabecera DROP CONSTRAINT pedidos_cabecera_ingefact_estado_check;
ALTER TABLE pedidos_cabecera ADD CONSTRAINT pedidos_cabecera_ingefact_estado_check
  CHECK (ingefact_estado IN (
    'encolado', 'facturando', 'facturada', 'error_facturacion',
    'anulando', 'anulada', 'error_anulacion', 'limite_alcanzado'
  ));

COMMENT ON COLUMN pedidos_cabecera.ingefact_estado IS
  'Último estado de la operación con IngeFact. NULL = nunca se intentó facturar. encolado = el trigger pidió la operación y la Edge Function todavía no la tomó.';

CREATE INDEX idx_pedidos_ingefact_encolados
  ON pedidos_cabecera (actualizado)
  WHERE ingefact_estado = 'encolado';

-- ----------------------------------------------------------------------------
-- 2. Total del periodo: los límites del periodo se calculan una sola vez
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION total_facturado_periodo_ingefact(
  p_tipo TEXT,
  p_excluir_pedido UUID DEFAULT NULL
)
RETURNS NUMERIC
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(SUM(COALESCE(p.ingefact_total, p.total, 0)), 0)
  FROM (SELECT inicio_periodo_facturacion(p_tipo) AS inicio,
               fin_periodo_facturacion(p_tipo)    AS fin) periodo,
       pedidos_cabecera p
  WHERE p.id IS DISTINCT FROM p_excluir_pedido
    AND (
      -- Cupo reservado: cuenta en el periodo de la reserva, emitida o aún
      -- pendiente de reintento.
      (p.ingefact_cupo_desde >= periodo.inicio
        AND p.ingefact_cupo_desde <  periodo.fin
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
        AND p.ingefact_enviado_en >= periodo.inicio
        AND p.ingefact_enviado_en <  periodo.fin)
      OR
      (p.ingefact_cupo_desde IS NULL
        AND p.ingefact_estado = 'facturando'
        AND p.ingefact_en_curso_desde > NOW() - INTERVAL '10 minutes'
        AND p.ingefact_en_curso_desde >= periodo.inicio
        AND p.ingefact_en_curso_desde <  periodo.fin)
    );
$$;

REVOKE EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Trigger: deja el pedido «encolado» al pedir la operación
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION encolar_operacion_ingefact()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estado_previo TEXT := CASE WHEN TG_OP = 'UPDATE' THEN OLD.estado END;
  v_factura_vigente BOOLEAN :=
    NEW.ingefact_factura_id IS NOT NULL AND NEW.ingefact_anulado_en IS NULL;
  v_accion TEXT;
  v_url TEXT;
  v_secreto TEXT;
BEGIN
  IF NEW.eliminado IS NOT NULL OR NEW.estado IS NOT DISTINCT FROM v_estado_previo THEN
    RETURN NEW;
  END IF;

  -- Al salir de «entregado» sin factura vigente se suelta la reserva, el
  -- borrador y cualquier facturación encolada (si vuelve a entregarse, es
  -- otra entrega: se evalúa el límite de nuevo).
  IF NEW.estado <> 'entregado' AND NOT v_factura_vigente THEN
    NEW.ingefact_cupo_desde := NULL;
    NEW.ingefact_borrador_id := NULL;
    NEW.ingefact_reintentable := false;
    IF NEW.ingefact_estado = 'encolado' THEN
      NEW.ingefact_estado := NULL;
    END IF;
  END IF;

  IF NEW.estado = 'entregado'
     AND NOT v_factura_vigente
     AND (SELECT facturacion_automatica_activo FROM configuracion_sistema) THEN
    v_accion := 'facturar';
  ELSIF NEW.estado <> 'entregado' AND v_factura_vigente THEN
    v_accion := 'anular';
  END IF;

  IF v_accion IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'facturacion_ingefact_url';
  SELECT decrypted_secret INTO v_secreto
    FROM vault.decrypted_secrets WHERE name = 'facturacion_ingefact_secreto';

  IF v_url IS NULL OR v_secreto IS NULL THEN
    NEW.ingefact_estado := CASE v_accion WHEN 'facturar' THEN 'error_facturacion' ELSE 'error_anulacion' END;
    NEW.ingefact_error := 'La facturación automática no está configurada en este servidor (falta el secret facturacion_ingefact_url en Vault).';
    RETURN NEW;
  END IF;

  NEW.ingefact_estado := 'encolado';
  NEW.ingefact_reintentos := 0;

  -- Timeout amplio: la Edge Function espera la respuesta de la DIAN. Si la
  -- llamada se pierde, el pedido sigue «encolado» y lo toma la cola.
  PERFORM net.http_post(
    url := v_url,
    body := jsonb_build_object('pedido_id', NEW.id, 'accion', v_accion),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-facturacion-secreto', v_secreto
    ),
    timeout_milliseconds := 60000
  );

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. La cola también despierta por pedidos encolados sin tomar. Las
--    anulaciones encoladas se procesan aunque la facturación automática esté
--    apagada (igual que el trigger, que anula con o sin la opción).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION reintentar_facturacion_ingefact()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url TEXT;
  v_secreto TEXT;
  v_automatica BOOLEAN :=
    COALESCE((SELECT facturacion_automatica_activo FROM configuracion_sistema), false);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pedidos_cabecera
    WHERE ingefact_estado = 'encolado'
      AND actualizado < NOW() - INTERVAL '3 minutes'
  ) AND NOT (v_automatica AND EXISTS (
    SELECT 1 FROM pedidos_cabecera
    WHERE ingefact_reintentable
      AND ingefact_estado = 'error_facturacion'
  )) THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_url
    FROM vault.decrypted_secrets WHERE name = 'facturacion_ingefact_url';
  SELECT decrypted_secret INTO v_secreto
    FROM vault.decrypted_secrets WHERE name = 'facturacion_ingefact_secreto';

  IF v_url IS NULL OR v_secreto IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    body := jsonb_build_object('accion', 'reintentar_pendientes'),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-facturacion-secreto', v_secreto
    ),
    timeout_milliseconds := 120000
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION reintentar_facturacion_ingefact() FROM PUBLIC, anon, authenticated;

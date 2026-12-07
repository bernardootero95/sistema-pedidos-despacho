-- ============================================================================
-- Reintento de envíos a IngeFact sin volver a sumar en el límite
-- ============================================================================
-- Desde el 2026-11-28 IngeFact serializa por empresa los envíos a la DIAN: si
-- hay otro en curso responde 409 de inmediato («Hay otro envío de documentos
-- en curso…», cabecera X-Ingefact-Error: envio_en_curso). Varias entregas
-- simultáneas disparan facturas en paralelo, una pasa y las demás quedaban en
-- error_facturacion, cada una con un borrador huérfano en IngeFact (y otro más
-- por cada reintento manual).
--
-- Esta migración:
--   1. Guarda el borrador de IngeFact en el pedido (ingefact_borrador_id) para
--      que todo reintento lo reuse en vez de crear otro.
--   2. Reserva el cupo del límite en el primer intento automático aprobado
--      (ingefact_cupo_desde). Esa factura cuenta en el periodo de la reserva,
--      aunque se emita días después en un reintento: los reintentos no vuelven
--      a pasar por el límite ni suman en el periodo en que por fin se emiten.
--      Mientras siga pendiente (error_facturacion) también cuenta en su
--      periodo, para que no se libere cupo que ya se aprobó.
--   3. Marca el 409 de «envío en curso» (ingefact_reintentable) y agenda con
--      pg_cron un reintento automático que la Edge Function procesa de a uno.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- ----------------------------------------------------------------------------
-- 1. Columnas
-- ----------------------------------------------------------------------------
ALTER TABLE pedidos_cabecera
  ADD COLUMN ingefact_borrador_id UUID,
  ADD COLUMN ingefact_cupo_desde TIMESTAMPTZ,
  ADD COLUMN ingefact_reintentable BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN ingefact_reintentos SMALLINT NOT NULL DEFAULT 0;

COMMENT ON COLUMN pedidos_cabecera.ingefact_borrador_id IS
  'Borrador creado en IngeFact y todavía no emitido. Los reintentos lo actualizan y envían en vez de crear otro.';
COMMENT ON COLUMN pedidos_cabecera.ingefact_cupo_desde IS
  'Momento en que la facturación automática aprobó este pedido contra el límite. La factura cuenta en ese periodo aunque se emita después.';
COMMENT ON COLUMN pedidos_cabecera.ingefact_reintentable IS
  'La emisión automática falló porque IngeFact tenía otro envío en curso (nada se emitió): lo reintenta reintentar_facturacion_ingefact(). Errores de red/5xx no se marcan: la DIAN pudo recibirlo y lo revisa una persona.';
COMMENT ON COLUMN pedidos_cabecera.ingefact_reintentos IS
  'Reintentos automáticos hechos; vuelve a 0 al emitir o con un intento manual. Tope en la Edge Function.';

-- Índice parcial para la cola de reintentos (pocas filas).
CREATE INDEX idx_pedidos_ingefact_reintentables
  ON pedidos_cabecera (actualizado)
  WHERE ingefact_reintentable AND ingefact_estado = 'error_facturacion';

-- Los pedidos que fallaron por el envío en curso ya habían pasado el límite
-- (llegaron a «facturando»): su cupo queda reservado en el día del intento.
-- Los errores de red viejos no se marcan: sin borrador guardado no se sabe si
-- IngeFact alcanzó a emitir, se revisan a mano.
UPDATE pedidos_cabecera
  SET ingefact_cupo_desde = actualizado,
      ingefact_reintentable = true
  WHERE ingefact_estado = 'error_facturacion'
    AND estado = 'entregado'
    AND eliminado IS NULL
    AND ingefact_error LIKE 'Hay otro envío de documentos en curso%';

-- ----------------------------------------------------------------------------
-- 2. Total del periodo con cupo reservado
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
  FROM pedidos_cabecera p
  WHERE p.id IS DISTINCT FROM p_excluir_pedido
    AND (
      -- Cupo reservado: cuenta en el periodo de la reserva, emitida o aún
      -- pendiente de reintento.
      (p.ingefact_cupo_desde >= inicio_periodo_facturacion(p_tipo)
        AND p.ingefact_cupo_desde <  fin_periodo_facturacion(p_tipo)
        AND (
          (p.ingefact_factura_id IS NOT NULL AND p.ingefact_anulado_en IS NULL)
          OR (p.estado = 'entregado'
              AND p.eliminado IS NULL
              AND p.ingefact_estado IN ('facturando', 'error_facturacion'))
        ))
      OR
      -- Sin reserva (manual o anterior a esta migración): cuenta al emitirse.
      (p.ingefact_cupo_desde IS NULL
        AND p.ingefact_factura_id IS NOT NULL
        AND p.ingefact_anulado_en IS NULL
        AND p.ingefact_enviado_en >= inicio_periodo_facturacion(p_tipo)
        AND p.ingefact_enviado_en <  fin_periodo_facturacion(p_tipo))
      OR
      (p.ingefact_cupo_desde IS NULL
        AND p.ingefact_estado = 'facturando'
        AND p.ingefact_en_curso_desde > NOW() - INTERVAL '10 minutes'
        AND p.ingefact_en_curso_desde >= inicio_periodo_facturacion(p_tipo)
        AND p.ingefact_en_curso_desde <  fin_periodo_facturacion(p_tipo))
    );
$$;

REVOKE EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION total_facturado_periodo_ingefact(TEXT, UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. iniciar_operacion_ingefact: un pedido con cupo reservado no vuelve a
--    pasar por el límite; el primer intento automático aprobado lo reserva.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION iniciar_operacion_ingefact(
  p_pedido_id UUID,
  p_accion TEXT,
  p_forzar BOOLEAN,
  p_automatico BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido RECORD;
  v_config RECORD;
  v_factura_vigente BOOLEAN;
  v_total_periodo NUMERIC;
  v_valor NUMERIC;
  v_periodo TEXT;
  v_motivo TEXT;
  v_reservar_cupo BOOLEAN := false;
BEGIN
  IF p_accion NOT IN ('facturar', 'anular') THEN
    RAISE EXCEPTION 'Acción inválida: %', p_accion;
  END IF;

  SELECT estado, total, ingefact_factura_id, ingefact_anulado_en, ingefact_en_curso_desde,
         ingefact_cupo_desde
    INTO v_pedido
    FROM pedidos_cabecera
    WHERE id = p_pedido_id
      AND eliminado IS NULL
    FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'Pedido no encontrado.';
  END IF;

  IF v_pedido.ingefact_en_curso_desde IS NOT NULL
     AND NOT (p_forzar AND v_pedido.ingefact_en_curso_desde < NOW() - INTERVAL '10 minutes') THEN
    RETURN 'Ya hay una operación con IngeFact en curso para este pedido.';
  END IF;

  v_factura_vigente :=
    v_pedido.ingefact_factura_id IS NOT NULL AND v_pedido.ingefact_anulado_en IS NULL;

  IF p_accion = 'facturar' THEN
    IF v_factura_vigente THEN
      RETURN 'Este pedido ya fue facturado en IngeFact.';
    END IF;
    IF v_pedido.estado <> 'entregado' THEN
      RETURN 'Solo se pueden facturar pedidos ya entregados.';
    END IF;

    -- Límite: solo la emisión automática y solo el primer intento. Un
    -- reintento (cupo ya reservado) no se vuelve a evaluar. El advisory lock
    -- serializa la evaluación + la reserva de pedidos simultáneos.
    IF p_automatico AND v_pedido.ingefact_cupo_desde IS NULL THEN
      v_reservar_cupo := true;

      SELECT facturacion_limite_tipo AS tipo, facturacion_limite_valor AS limite
        INTO v_config
        FROM configuracion_sistema;

      IF v_config.tipo <> 'ilimitada' THEN
        PERFORM pg_advisory_xact_lock(hashtext('limite_facturacion_ingefact'));

        v_total_periodo := total_facturado_periodo_ingefact(v_config.tipo, p_pedido_id);
        v_valor := COALESCE(v_pedido.total, 0);
        v_periodo := CASE v_config.tipo WHEN 'mensual' THEN 'mensual' ELSE 'diario' END;

        IF v_total_periodo >= v_config.limite THEN
          v_motivo := format(
            'Límite de facturación %s alcanzado: ya se facturaron %s de %s. Se puede enviar a mano con «Enviar Factura».',
            v_periodo, formato_pesos_mensaje(v_total_periodo), formato_pesos_mensaje(v_config.limite)
          );
        ELSIF v_total_periodo + v_valor > v_config.limite * 1.10 THEN
          v_motivo := format(
            'Esta factura (%s) superaría el límite %s de %s en más del 10 %%: ya se facturaron %s. Se puede enviar a mano con «Enviar Factura».',
            formato_pesos_mensaje(v_valor), v_periodo,
            formato_pesos_mensaje(v_config.limite), formato_pesos_mensaje(v_total_periodo)
          );
        END IF;

        IF v_motivo IS NOT NULL THEN
          UPDATE pedidos_cabecera
            SET ingefact_estado = 'limite_alcanzado',
                ingefact_error = v_motivo,
                ingefact_reintentable = false
            WHERE id = p_pedido_id;
          RETURN v_motivo;
        END IF;
      END IF;
    END IF;
  ELSE
    IF NOT v_factura_vigente THEN
      RETURN 'Este pedido no tiene una factura vigente para anular.';
    END IF;
    IF v_pedido.estado = 'entregado' THEN
      RETURN 'No se anula la factura de un pedido entregado.';
    END IF;
  END IF;

  UPDATE pedidos_cabecera
    SET ingefact_estado = CASE p_accion WHEN 'facturar' THEN 'facturando' ELSE 'anulando' END,
        ingefact_error = NULL,
        ingefact_reintentable = false,
        ingefact_en_curso_desde = NOW(),
        ingefact_cupo_desde = CASE WHEN v_reservar_cupo THEN NOW() ELSE ingefact_cupo_desde END
    WHERE id = p_pedido_id;

  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION iniciar_operacion_ingefact(UUID, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION iniciar_operacion_ingefact(UUID, TEXT, BOOLEAN, BOOLEAN) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Trigger: al salir de «entregado» sin factura vigente se suelta la
--    reserva y el borrador (si vuelve a entregarse, es otra entrega: se evalúa
--    el límite de nuevo y se arma la factura con lo que tenga el pedido).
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

  IF NEW.estado <> 'entregado' AND NOT v_factura_vigente THEN
    NEW.ingefact_cupo_desde := NULL;
    NEW.ingefact_borrador_id := NULL;
    NEW.ingefact_reintentable := false;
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

  -- Timeout amplio: la Edge Function espera la respuesta de la DIAN.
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
-- 5. Reintento automático: cada 2 minutos pide a la Edge Function que procese
--    la cola de errores pasajeros. Ella los envía de a uno (IngeFact acepta un
--    envío a la vez por empresa), así que no se disparan en paralelo.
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
BEGIN
  IF NOT COALESCE((SELECT facturacion_automatica_activo FROM configuracion_sistema), false) THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pedidos_cabecera
    WHERE ingefact_reintentable
      AND ingefact_estado = 'error_facturacion'
  ) THEN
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

SELECT cron.unschedule(jobid)
  FROM cron.job
  WHERE jobname = 'reintentar_facturacion_ingefact';

SELECT cron.schedule(
  'reintentar_facturacion_ingefact',
  '*/2 * * * *',
  $$SELECT public.reintentar_facturacion_ingefact()$$
);

-- ============================================================================
-- Aviso y bloqueo por mensualidad pendiente
-- ============================================================================
-- El proveedor del sistema (rol soporte) marca en cada proyecto si la empresa
-- está al día con la mensualidad. Reglas (definidas con el usuario, 2026-12-03):
--
--   * estado 'al_dia'    : uso normal.
--   * estado 'aviso'     : todos los usuarios ven un banner «mensualidad
--                          pendiente, el servicio se suspende el <fecha_limite>».
--                          Desde fecha_limite (America/Bogota) se bloquea solo.
--   * estado 'bloqueado' : bloqueo inmediato, sin fecha.
--
--   * Bloqueado = pantalla «servicio suspendido» en la app Y el servidor niega
--     los datos: obtener_rol_actual() devuelve NULL para todo rol que no sea
--     soporte, y como todas las políticas RLS y RPC pasan por ella, el
--     bloqueo no se puede saltar llamando a la API directamente.
--   * soporte nunca se bloquea (es quien reactiva) y es el único que puede
--     cambiar el estado; gerencia no.
--
-- La tabla no tiene políticas: se lee con obtener_estado_suscripcion() (debe
-- funcionar también para un usuario bloqueado, que ya no tiene rol) y se
-- escribe con actualizar_suscripcion().
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tabla (fila única, mismo patrón que configuracion_sistema/datos_empresa)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS suscripcion (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  estado TEXT NOT NULL DEFAULT 'al_dia',
  fecha_limite DATE,
  mensaje VARCHAR(500),
  creado TIMESTAMPTZ DEFAULT timezone('utc', now()) NOT NULL,
  actualizado TIMESTAMPTZ DEFAULT timezone('utc', now()) NOT NULL,
  CONSTRAINT suscripcion_estado_check
    CHECK (estado IN ('al_dia', 'aviso', 'bloqueado')),
  CONSTRAINT suscripcion_fecha_limite_check
    CHECK ((estado = 'aviso') = (fecha_limite IS NOT NULL))
);

COMMENT ON TABLE suscripcion IS
  'Estado de la mensualidad de la empresa (fila única). Solo soporte la cambia.';
COMMENT ON COLUMN suscripcion.fecha_limite IS
  'Con estado aviso: día (America/Bogota) desde el que el servicio queda bloqueado.';

INSERT INTO suscripcion DEFAULT VALUES ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS set_timestamp_suscripcion ON suscripcion;
CREATE TRIGGER set_timestamp_suscripcion
  BEFORE UPDATE ON suscripcion
  FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp();

DROP TRIGGER IF EXISTS auditoria_suscripcion ON suscripcion;
CREATE TRIGGER auditoria_suscripcion
  AFTER INSERT OR UPDATE OR DELETE ON suscripcion
  FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

ALTER TABLE suscripcion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE suscripcion FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. ¿Está bloqueada la empresa? (estado efectivo, con la fecha límite)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION suscripcion_bloqueada()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT s.estado = 'bloqueado'
         OR (s.estado = 'aviso'
             AND s.fecha_limite <= (now() AT TIME ZONE 'America/Bogota')::date)
       FROM suscripcion s),
    false
  );
$$;

REVOKE ALL ON FUNCTION suscripcion_bloqueada() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION suscripcion_bloqueada() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Bloqueo en el servidor: sin rol para nadie salvo soporte
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION obtener_rol_actual()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.nombre
  FROM perfiles p
  JOIN roles r ON r.id = p.rol_id
  WHERE p.id = auth.uid()
    AND p.estado = true
    AND p.eliminado IS NULL
    AND (r.nombre = 'soporte' OR NOT suscripcion_bloqueada())
  LIMIT 1;
$$;

-- Con rol NULL la condición `NULL NOT IN (...)` no es verdadera y el trigger
-- dejaba pasar el cambio: un usuario bloqueado (o inactivo con sesión viva)
-- podía asignarse otro rol vía perfiles_update_propio. Sin usuario (SQL del
-- panel, service_role) se sigue permitiendo, como hasta ahora.
CREATE OR REPLACE FUNCTION bloquear_autoescalada_privilegios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND COALESCE(obtener_rol_actual(), '') NOT IN ('gerencia', 'soporte') THEN
    IF NEW.rol_id IS DISTINCT FROM OLD.rol_id THEN
      RAISE EXCEPTION 'No tienes permiso para cambiar el rol de un usuario.';
    END IF;
    IF NEW.estado IS DISTINCT FROM OLD.estado THEN
      RAISE EXCEPTION 'No tienes permiso para activar/desactivar usuarios.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. Lectura (todos los usuarios, incluso bloqueados)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION obtener_estado_suscripcion()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'estado', s.estado,
    'fecha_limite', s.fecha_limite,
    'mensaje', s.mensaje,
    'bloqueado', suscripcion_bloqueada(),
    -- Calculado aquí para no depender de la zona horaria del navegador.
    'dias_restantes',
      CASE WHEN s.estado = 'aviso'
        THEN s.fecha_limite - (now() AT TIME ZONE 'America/Bogota')::date
      END
  )
  FROM suscripcion s;
$$;

REVOKE ALL ON FUNCTION obtener_estado_suscripcion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION obtener_estado_suscripcion() TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Escritura (solo soporte)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION actualizar_suscripcion(
  p_estado TEXT,
  p_fecha_limite DATE,
  p_mensaje TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mensaje TEXT := NULLIF(btrim(COALESCE(p_mensaje, '')), '');
BEGIN
  IF obtener_rol_actual() IS DISTINCT FROM 'soporte' THEN
    RAISE EXCEPTION 'Solo soporte puede cambiar el estado de la mensualidad.';
  END IF;

  IF p_estado NOT IN ('al_dia', 'aviso', 'bloqueado') THEN
    RAISE EXCEPTION 'Estado de mensualidad no válido: %', p_estado;
  END IF;

  IF p_estado = 'aviso' THEN
    IF p_fecha_limite IS NULL THEN
      RAISE EXCEPTION 'Indica la fecha en que se suspende el servicio.';
    END IF;
    IF p_fecha_limite <= (now() AT TIME ZONE 'America/Bogota')::date THEN
      RAISE EXCEPTION 'La fecha de suspensión debe ser posterior a hoy. Para bloquear ya, usa «Bloqueado».';
    END IF;
  END IF;

  IF char_length(v_mensaje) > 500 THEN
    RAISE EXCEPTION 'El mensaje no puede superar 500 caracteres.';
  END IF;

  PERFORM 1 FROM suscripcion WHERE id = true FOR UPDATE;

  UPDATE suscripcion
     SET estado = p_estado,
         fecha_limite = CASE WHEN p_estado = 'aviso' THEN p_fecha_limite END,
         mensaje = CASE WHEN p_estado = 'al_dia' THEN NULL ELSE v_mensaje END
   WHERE id = true;

  RETURN obtener_estado_suscripcion();
END;
$$;

REVOKE ALL ON FUNCTION actualizar_suscripcion(TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION actualizar_suscripcion(TEXT, DATE, TEXT) TO authenticated;

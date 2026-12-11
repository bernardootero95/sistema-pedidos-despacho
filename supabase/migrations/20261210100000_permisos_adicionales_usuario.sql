-- ============================================================================
-- Permisos adicionales por usuario
-- ============================================================================
-- Hasta ahora lo que un usuario puede hacer depende solo de su rol. Gerencia
-- y soporte pueden ahora conceder a un usuario puntual acciones extra de un
-- catálogo cerrado, sin cambiarle el rol ni abrirle el permiso a todo el rol.
--
-- Reglas:
-- - Los permisos solo SUMAN a lo que trae el rol; nunca quitan.
-- - El catálogo es cerrado: el CHECK de la columna y tiene_permiso() son la
--   lista de permisos válidos. Agregar uno = ampliar ambos aquí y el catálogo
--   del frontend (src/config/permisos.js), y cambiar la RLS/RPC que lo use.
-- - Solo se escriben por la RPC guardar_permisos_usuario (no hay política de
--   escritura directa).
--
-- Primer permiso: 'productos.consultar' — ver el catálogo de productos en
-- solo lectura. No abre datos nuevos: productos y productos_precios ya los
-- lee vendedor/cajera (para armar pedidos); costos y precios mayoristas
-- siguen protegidos por su propia RLS.
-- ============================================================================

CREATE TABLE IF NOT EXISTS perfiles_permisos (
  id BIGSERIAL PRIMARY KEY,
  perfil_id UUID NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
  permiso VARCHAR(60) NOT NULL
    CONSTRAINT perfiles_permisos_permiso_check CHECK (permiso IN ('productos.consultar')),
  concedido_por UUID REFERENCES perfiles(id) DEFAULT auth.uid(),
  estado BOOLEAN DEFAULT true NOT NULL,
  creado TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  actualizado TIMESTAMPTZ DEFAULT NOW() NOT NULL,
  eliminado TIMESTAMPTZ DEFAULT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS perfiles_permisos_perfil_permiso_key
  ON perfiles_permisos (perfil_id, permiso)
  WHERE eliminado IS NULL;

DROP TRIGGER IF EXISTS set_timestamp_perfiles_permisos ON perfiles_permisos;
CREATE TRIGGER set_timestamp_perfiles_permisos
  BEFORE UPDATE ON perfiles_permisos
  FOR EACH ROW EXECUTE FUNCTION actualizar_timestamp();

DROP TRIGGER IF EXISTS audit_perfiles_permisos ON perfiles_permisos;
CREATE TRIGGER audit_perfiles_permisos
  AFTER INSERT OR UPDATE OR DELETE ON perfiles_permisos
  FOR EACH ROW EXECUTE FUNCTION registrar_auditoria();

ALTER TABLE perfiles_permisos ENABLE ROW LEVEL SECURITY;

-- Cada usuario lee sus propios permisos (para armar su menú al iniciar
-- sesión); gerencia/soporte leen los de todos (pantalla de Usuarios).
DROP POLICY IF EXISTS "perfiles_permisos_select" ON perfiles_permisos;
CREATE POLICY "perfiles_permisos_select" ON perfiles_permisos
  FOR SELECT TO authenticated
  USING (
    perfil_id = (SELECT auth.uid())
    OR (SELECT obtener_rol_actual()) IN ('soporte', 'gerencia')
  );

REVOKE INSERT, UPDATE, DELETE ON perfiles_permisos FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- tiene_permiso: true si el rol del usuario actual ya trae el permiso o si se
-- le concedió como adicional. Para usar en RLS/RPC envuelta en (SELECT …).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tiene_permiso(p_permiso TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol TEXT := obtener_rol_actual();
BEGIN
  IF v_rol IS NULL THEN
    RETURN false;
  END IF;

  -- Roles que ya traen el permiso (mismo criterio que ROLES_MODULO).
  IF p_permiso = 'productos.consultar'
     AND v_rol IN ('soporte', 'gerencia', 'despachador') THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM perfiles_permisos
    WHERE perfil_id = auth.uid()
      AND permiso = p_permiso
      AND estado = true
      AND eliminado IS NULL
  );
END;
$$;

GRANT EXECUTE ON FUNCTION tiene_permiso(TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION tiene_permiso(TEXT) FROM anon, public;

-- ----------------------------------------------------------------------------
-- guardar_permisos_usuario: deja al usuario con exactamente p_permisos como
-- permisos adicionales. Los que salen se dan de baja con soft delete; los
-- que entran se insertan. Devuelve la lista final.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION guardar_permisos_usuario(p_user_id UUID, p_permisos TEXT[])
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rol_actual TEXT := obtener_rol_actual();
  v_rol_destino TEXT;
  v_permisos TEXT[] := COALESCE(p_permisos, ARRAY[]::TEXT[]);
  v_resultado TEXT[];
BEGIN
  IF v_rol_actual IS NULL OR v_rol_actual NOT IN ('gerencia', 'soporte') THEN
    RAISE EXCEPTION 'No tienes permiso para cambiar los permisos de un usuario.';
  END IF;

  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'No puedes cambiar tus propios permisos.';
  END IF;

  -- Bloquea la fila del perfil para que dos guardados simultáneos no se
  -- pisen al calcular altas y bajas.
  SELECT r.nombre INTO v_rol_destino
  FROM perfiles p
  JOIN roles r ON r.id = p.rol_id
  WHERE p.id = p_user_id AND p.eliminado IS NULL
  FOR UPDATE OF p;

  IF v_rol_destino IS NULL THEN
    RAISE EXCEPTION 'Usuario no encontrado.';
  END IF;

  IF v_rol_destino IN ('soporte', 'gerencia') THEN
    RAISE EXCEPTION 'Soporte y gerencia ya tienen todos los permisos.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(v_permisos) AS x(permiso)
    WHERE x.permiso IS NULL OR x.permiso NOT IN ('productos.consultar')
  ) THEN
    RAISE EXCEPTION 'Hay un permiso no válido.';
  END IF;

  UPDATE perfiles_permisos
  SET eliminado = NOW(), estado = false
  WHERE perfil_id = p_user_id
    AND eliminado IS NULL
    AND permiso <> ALL (v_permisos);

  INSERT INTO perfiles_permisos (perfil_id, permiso, concedido_por)
  SELECT p_user_id, x.permiso, auth.uid()
  FROM (SELECT DISTINCT unnest(v_permisos) AS permiso) x
  WHERE NOT EXISTS (
    SELECT 1 FROM perfiles_permisos pp
    WHERE pp.perfil_id = p_user_id
      AND pp.permiso = x.permiso
      AND pp.eliminado IS NULL
  );

  SELECT COALESCE(array_agg(permiso ORDER BY permiso), ARRAY[]::TEXT[])
  INTO v_resultado
  FROM perfiles_permisos
  WHERE perfil_id = p_user_id AND eliminado IS NULL;

  RETURN v_resultado;
END;
$$;

GRANT EXECUTE ON FUNCTION guardar_permisos_usuario(UUID, TEXT[]) TO authenticated;
REVOKE EXECUTE ON FUNCTION guardar_permisos_usuario(UUID, TEXT[]) FROM anon, public;

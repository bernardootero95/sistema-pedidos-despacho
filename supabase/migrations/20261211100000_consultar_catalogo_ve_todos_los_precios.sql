-- ============================================================================
-- Permiso "consultar catálogo": ver todos los precios, en solo lectura
-- ============================================================================
-- Con productos.consultar el usuario veía el precio base y los diferenciados,
-- pero no las franjas al por mayor: productos_precios_mayoristas solo la lee
-- soporte/gerencia (a vendedor/cajera el servidor les resuelve el precio
-- mayorista al armar el pedido, vía resolver_precio_pedido). Y un repartidor
-- con el permiso no leía ni los diferenciados (productos_precios/tipos_precio
-- no incluyen su rol).
--
-- Se agrega una política de SOLO LECTURA en esas tres tablas para quien tenga
-- el permiso concedido como adicional. No se abre a todo el rol: un vendedor
-- sin el permiso sigue sin leer las franjas. Las políticas de escritura no
-- cambian, así que nadie puede editar precios por tener este permiso.
-- ============================================================================

-- true si al usuario actual se le concedió `p_permiso` como adicional (no
-- mira el rol). Respeta el bloqueo por mensualidad: obtener_rol_actual()
-- devuelve NULL al usuario bloqueado.
CREATE OR REPLACE FUNCTION tiene_permiso_adicional(p_permiso TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT obtener_rol_actual() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM perfiles_permisos
      WHERE perfil_id = auth.uid()
        AND permiso = p_permiso
        AND estado = true
        AND eliminado IS NULL
    );
$$;

GRANT EXECUTE ON FUNCTION tiene_permiso_adicional(TEXT) TO authenticated;
REVOKE EXECUTE ON FUNCTION tiene_permiso_adicional(TEXT) FROM anon, public;

DROP POLICY IF EXISTS "precios_mayoristas_select_consulta" ON productos_precios_mayoristas;
CREATE POLICY "precios_mayoristas_select_consulta" ON productos_precios_mayoristas
  FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso_adicional('productos.consultar')));

DROP POLICY IF EXISTS "productos_precios_select_consulta" ON productos_precios;
CREATE POLICY "productos_precios_select_consulta" ON productos_precios
  FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso_adicional('productos.consultar')));

DROP POLICY IF EXISTS "tipos_precio_select_consulta" ON tipos_precio;
CREATE POLICY "tipos_precio_select_consulta" ON tipos_precio
  FOR SELECT TO authenticated
  USING ((SELECT tiene_permiso_adicional('productos.consultar')));

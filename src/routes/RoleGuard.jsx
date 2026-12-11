import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { tieneAcceso } from "../config/permisos";

/**
 * Protege un grupo de rutas anidadas según el rol del usuario autenticado,
 * o según un permiso adicional (`permiso`) que gerencia le haya concedido.
 * Se monta siempre dentro del layout ya protegido por autenticación en
 * AppRouter, así que aquí solo se valida el acceso: si no está autorizado,
 * lo manda al Dashboard (accesible para todos los roles) en vez de un 404.
 */
export const RoleGuard = ({ roles, permiso }) => {
  const { user } = useAuth();

  return tieneAcceso(user, roles, permiso) ? (
    <Outlet />
  ) : (
    <Navigate to="/dashboard" replace />
  );
};

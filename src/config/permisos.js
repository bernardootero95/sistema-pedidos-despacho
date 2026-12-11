import { ROLES_MODULO } from "./roles";

/**
 * Permisos adicionales que gerencia/soporte pueden conceder a un usuario
 * puntual, además de lo que trae su rol. Catálogo cerrado: debe coincidir con
 * el CHECK de perfiles_permisos.permiso y con tiene_permiso() en el servidor
 * (migración permisos_adicionales_usuario). Agregar uno = ampliar ambos lados.
 */
export const PERMISOS = {
  PRODUCTOS_CONSULTAR: "productos.consultar",
};

/**
 * Catálogo para la pantalla de Usuarios. `rolesBase` son los roles que ya
 * traen el permiso: a ellos no se les ofrece (no aportaría nada).
 */
export const CATALOGO_PERMISOS = [
  {
    valor: PERMISOS.PRODUCTOS_CONSULTAR,
    etiqueta: "Consultar catálogo de productos",
    descripcion:
      "Ver el catálogo con stock y todos los precios (base, diferenciados y al por mayor), en solo lectura. No muestra costos ni permite editar.",
    rolesBase: ROLES_MODULO.PRODUCTOS,
  },
];

/** Roles a los que no se les asignan permisos adicionales: ya lo tienen todo. */
export const ROLES_SIN_PERMISOS_ADICIONALES = ["soporte", "gerencia"];

/** Permisos del catálogo que tiene sentido ofrecerle a un rol. */
export const getPermisosAsignables = (rol) =>
  ROLES_SIN_PERMISOS_ADICIONALES.includes(rol)
    ? []
    : CATALOGO_PERMISOS.filter((p) => !p.rolesBase.includes(rol));

/**
 * true si el usuario puede entrar a algo restringido por `roles`, ya sea por
 * su rol o por tener `permiso` como adicional.
 *
 * @param {{ rol: string, permisosAdicionales?: string[] } | null} user
 * @param {string[]} roles
 * @param {string} [permiso]
 */
export const tieneAcceso = (user, roles, permiso) => {
  if (!user) return false;
  if (roles.includes(user.rol)) return true;
  return Boolean(permiso) && (user.permisosAdicionales ?? []).includes(permiso);
};

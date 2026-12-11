// src/modules/users/utils/permisosUsuarioValidations.js
import { getPermisosAsignables } from "../../../config/permisos";

/**
 * Diccionario de validadores de los permisos adicionales de un usuario (mismo
 * patrón que el resto de validaciones). Replica lo que valida
 * guardar_permisos_usuario en el servidor, que es la fuente de verdad.
 */
export const validators = {
  permisos: (permisos, { rol }) => {
    if (!Array.isArray(permisos)) return "Lista de permisos no válida.";
    const asignables = getPermisosAsignables(rol).map((p) => p.valor);
    if (permisos.some((permiso) => !asignables.includes(permiso))) {
      return "Hay un permiso que no aplica a este usuario.";
    }
    return "";
  },
};

/** Valida los permisos antes de guardar. Devuelve el error o "". */
export const validatePermisosUsuario = (permisos, contexto) =>
  validators.permisos(permisos, contexto);

/** Agrega o quita un permiso sin duplicarlo. */
export const alternarPermiso = (permisos, permiso) =>
  permisos.includes(permiso)
    ? permisos.filter((p) => p !== permiso)
    : [...permisos, permiso];

/**
 * true si `usuarioActual` puede editar los permisos adicionales de
 * `usuarioDestino`: solo gerencia/soporte, nunca los propios, y nunca a
 * soporte/gerencia (ya lo tienen todo).
 */
export const puedeEditarPermisos = (usuarioActual, usuarioDestino) =>
  ["soporte", "gerencia"].includes(usuarioActual?.rol) &&
  usuarioDestino?.id !== usuarioActual?.id &&
  getPermisosAsignables(usuarioDestino?.roles?.nombre).length > 0;

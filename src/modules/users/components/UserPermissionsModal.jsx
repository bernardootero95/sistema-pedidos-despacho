import { useEffect, useState } from "react";
import { X, Save, ShieldAlert, ShieldPlus, Loader2 } from "lucide-react";
import { userService } from "../services/userService";
import { getPermisosAsignables } from "../../../config/permisos";
import {
  alternarPermiso,
  validatePermisosUsuario,
} from "../utils/permisosUsuarioValidations";

/**
 * Permisos adicionales de un usuario: acciones puntuales que gerencia/
 * soporte le conceden además de su rol. Solo se ofrecen los permisos que su
 * rol no trae ya.
 */
export const UserPermissionsModal = ({ user, onSuccess, onCancel }) => {
  const rol = user.roles?.nombre;
  const asignables = getPermisosAsignables(rol);

  const [permisos, setPermisos] = useState([]);
  const [loading, setLoading] = useState(true);
  // Si no se pudieron leer los actuales no se deja guardar: guardaría una
  // lista vacía y le quitaría al usuario lo que ya tenía.
  const [cargaFallida, setCargaFallida] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelado = false;
    const valores = getPermisosAsignables(rol).map((p) => p.valor);

    userService
      .getPermisosUsuario(user.id)
      .then((actuales) => {
        // Uno que el rol ya trae (p. ej. tras cambiarle el rol) no se
        // muestra: al guardar se da de baja por redundante.
        if (!cancelado) setPermisos(actuales.filter((p) => valores.includes(p)));
      })
      .catch((err) => {
        if (cancelado) return;
        setError(err.message);
        setCargaFallida(true);
      })
      .finally(() => !cancelado && setLoading(false));

    return () => {
      cancelado = true;
    };
  }, [user.id, rol]);

  const handleToggle = (permiso) => {
    const siguiente = alternarPermiso(permisos, permiso);
    setPermisos(siguiente);
    setError(validatePermisosUsuario(siguiente, { rol }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (cargaFallida) return;
    const errorValidacion = validatePermisosUsuario(permisos, { rol });
    setError(errorValidacion);
    if (errorValidacion) return;

    setIsSubmitting(true);
    try {
      await userService.guardarPermisosUsuario(user.id, permisos);
      onSuccess();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-100">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldPlus className="w-5 h-5 text-primary" />
            Permisos adicionales
          </h2>
          <button
            onClick={onCancel}
            className="p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm">
            <p className="font-bold text-slate-800">{user.nombre_completo}</p>
            <p className="text-xs text-slate-500">
              @{user.nombre_usuario} · <span className="capitalize">{rol}</span>
            </p>
          </div>

          <p className="text-xs text-slate-500">
            Se suman a lo que ya permite su rol. El cambio aplica la próxima
            vez que el usuario inicie sesión o recargue la página.
          </p>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg flex items-start gap-2 text-sm font-semibold">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}

          {cargaFallida ? null : loading ? (
            <div className="flex items-center justify-center py-6 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : (
            <form
              id="user-permissions-form"
              onSubmit={handleSubmit}
              className="space-y-2"
              noValidate
            >
              {asignables.map((permiso) => (
                <label
                  key={permiso.valor}
                  className="flex items-start gap-3 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={permisos.includes(permiso.valor)}
                    onChange={() => handleToggle(permiso.valor)}
                    className="mt-0.5 h-4 w-4 accent-primary"
                  />
                  <span>
                    <span className="block text-sm font-bold text-slate-800">
                      {permiso.etiqueta}
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      {permiso.descripcion}
                    </span>
                  </span>
                </label>
              ))}
            </form>
          )}
        </div>

        <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="user-permissions-form"
            disabled={isSubmitting || loading || cargaFallida}
            className="px-4 py-2.5 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-sm font-bold rounded-lg shadow-sm flex items-center gap-2 transition-all"
          >
            <Save className="w-4 h-4" />
            {isSubmitting ? "Guardando..." : "Guardar Permisos"}
          </button>
        </div>
      </div>
    </div>
  );
};

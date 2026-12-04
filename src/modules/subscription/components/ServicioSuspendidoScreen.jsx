import { useState } from "react";
import { Lock, LogOut, RefreshCw } from "lucide-react";
import { tenantConfig } from "../../../config/tenant";
import { TenantLogo } from "../../../components/brand/TenantLogo";

/**
 * Reemplaza toda la app cuando la empresa está bloqueada por mensualidad
 * pendiente (salvo para soporte). El servidor ya niega los datos; esto solo
 * lo explica y deja reintentar o cerrar sesión.
 */
export const ServicioSuspendidoScreen = ({ mensaje, onReintentar, onLogout }) => {
  const [reintentando, setReintentando] = useState(false);

  const reintentar = async () => {
    setReintentando(true);
    try {
      await onReintentar();
    } finally {
      setReintentando(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 text-center space-y-5">
        <div className="mx-auto w-16 h-16 p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-primary">
          <TenantLogo className="w-full h-full" iconClassName="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-slate-900 flex items-center justify-center gap-2">
            <Lock className="w-5 h-5 text-red-600" />
            Servicio suspendido
          </h1>
          <p className="text-sm text-slate-600">
            El acceso a {tenantConfig.name} está suspendido por mensualidad pendiente de pago.
            Comuníquese con su proveedor del sistema para reactivarlo.
          </p>
          {mensaje && (
            <p className="text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3">
              {mensaje}
            </p>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <button
            type="button"
            onClick={reintentar}
            disabled={reintentando}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-primary text-white hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${reintentando ? "animate-spin" : ""}`} />
            Volver a verificar
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  );
};

import { AlertTriangle, Lock } from "lucide-react";
import { textoSuspension } from "../utils/avisoSuscripcion";

/**
 * Franja superior del layout: aviso de mensualidad pendiente (todos los
 * usuarios) o, si ya está bloqueado, el recordatorio para soporte, que es el
 * único que sigue entrando. Al día no muestra nada.
 */
export const SuscripcionBanner = ({ estado }) => {
  if (!estado) return null;

  if (estado.bloqueado)
    return (
      <div role="status" className="px-4 sm:px-6 py-2 bg-red-600 text-white text-sm flex items-center gap-2">
        <Lock className="w-4 h-4 shrink-0" />
        <span>
          Sistema bloqueado por mensualidad pendiente: solo soporte tiene acceso. Márcalo «Al
          día» en Datos Empresa para reactivarlo.
        </span>
      </div>
    );

  if (estado.estado !== "aviso") return null;

  return (
    <div role="alert" className="px-4 sm:px-6 py-2 bg-amber-100 border-b border-amber-300 text-amber-900 text-sm flex items-start gap-2">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <p>
        <span className="font-semibold">Mensualidad pendiente de pago.</span>{" "}
        {textoSuspension(estado)}
        {estado.mensaje && <span className="block sm:inline sm:ml-1">{estado.mensaje}</span>}
      </p>
    </div>
  );
};

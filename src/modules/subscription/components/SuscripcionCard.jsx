import { CreditCard, Loader2 } from "lucide-react";
import { useSuscripcion } from "../../../context/useSuscripcion";
import { formatearFechaLimite } from "../utils/avisoSuscripcion";
import { SuscripcionForm } from "./SuscripcionForm";

const EstadoActual = ({ estado }) => {
  if (estado.bloqueado)
    return (
      <p className="text-sm font-semibold text-red-600">
        Bloqueado: solo soporte puede entrar al sistema.
      </p>
    );
  if (estado.estado === "aviso")
    return (
      <p className="text-sm font-semibold text-amber-600">
        Aviso activo: se bloquea el {formatearFechaLimite(estado.fechaLimite)}.
      </p>
    );
  return <p className="text-sm font-semibold text-emerald-600">Al día.</p>;
};

/**
 * Mensualidad del sistema (solo soporte): aviso de pago pendiente y bloqueo
 * de acceso. La regla la aplica el servidor (actualizar_suscripcion y
 * obtener_rol_actual); acá solo se configura.
 */
export const SuscripcionCard = () => {
  const { estado, recargar } = useSuscripcion();

  return (
    <section className="p-4 sm:p-5 bg-white rounded-xl border border-slate-200 shadow-sm space-y-4">
      <div className="flex items-start gap-3">
        <div className="p-2 bg-primary/10 text-primary rounded-lg shrink-0">
          <CreditCard className="w-5 h-5" />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="font-bold text-slate-900">Mensualidad del sistema</p>
          <p className="text-xs sm:text-sm text-slate-500">
            Solo la ve soporte. Con «Aviso de pago» todos los usuarios ven un mensaje con la
            fecha de suspensión y ese día se bloquea solo. Bloqueado, nadie salvo soporte puede
            usar el sistema hasta que lo marques «Al día».
          </p>
          {estado && <EstadoActual estado={estado} />}
        </div>
      </div>

      {estado ? (
        <SuscripcionForm
          key={`${estado.estado}|${estado.fechaLimite}|${estado.mensaje}`}
          estadoActual={estado}
          onGuardado={recargar}
        />
      ) : (
        <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
      )}
    </section>
  );
};

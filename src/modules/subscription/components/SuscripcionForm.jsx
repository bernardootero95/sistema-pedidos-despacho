import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useToast } from "../../../context/useToast";
import { suscripcionService } from "../services/suscripcionService";
import {
  ESTADOS_SUSCRIPCION,
  MENSAJE_MAXIMO,
  validateSuscripcionField,
  validateSuscripcionForm,
} from "../utils/suscripcionValidations";

const CAMPOS = ["estado", "fechaLimite", "mensaje"];

/**
 * Formulario del estado de la mensualidad. Nace del estado guardado: quien
 * lo usa lo remonta (key) cuando este cambia. Bloquear pide un segundo click.
 */
export const SuscripcionForm = ({ estadoActual, onGuardado }) => {
  const { showError, showSuccess } = useToast();
  const [form, setForm] = useState({
    estado: estadoActual.estado,
    fechaLimite: estadoActual.fechaLimite ?? "",
    mensaje: estadoActual.mensaje ?? "",
  });
  const [tocados, setTocados] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [confirmandoBloqueo, setConfirmandoBloqueo] = useState(false);

  const errores = validateSuscripcionForm(form);
  const error = (campo) =>
    tocados[campo] ? validateSuscripcionField(campo, form[campo], form) : "";
  const sinCambios =
    form.estado === estadoActual.estado &&
    (form.estado !== "aviso" || form.fechaLimite === (estadoActual.fechaLimite ?? "")) &&
    form.mensaje.trim() === (estadoActual.mensaje ?? "");

  const cambiar = (campo, valor) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    setConfirmandoBloqueo(false);
  };

  const handleGuardar = async (e) => {
    e.preventDefault();
    setTocados(Object.fromEntries(CAMPOS.map((c) => [c, true])));
    if (Object.keys(errores).length > 0) return;
    if (form.estado === "bloqueado" && !confirmandoBloqueo) {
      setConfirmandoBloqueo(true);
      return;
    }
    setGuardando(true);
    try {
      await suscripcionService.actualizar(form);
      await onGuardado();
      showSuccess("Estado de la mensualidad actualizado.");
    } catch (err) {
      showError(err.message);
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={handleGuardar} className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Estado de la mensualidad">
        {ESTADOS_SUSCRIPCION.map(({ valor, etiqueta, detalle }) => (
          <label
            key={valor}
            className={`cursor-pointer rounded-lg border p-3 text-sm transition-colors ${
              form.estado === valor
                ? "border-primary bg-primary/5"
                : "border-slate-200 hover:border-slate-300"
            }`}
          >
            <input
              type="radio"
              name="suscripcion_estado"
              value={valor}
              checked={form.estado === valor}
              onChange={() => cambiar("estado", valor)}
              className="sr-only"
            />
            <span className="block font-semibold text-slate-900">{etiqueta}</span>
            <span className="block text-xs text-slate-500 mt-0.5">{detalle}</span>
          </label>
        ))}
      </div>

      {form.estado === "aviso" && (
        <div>
          <label htmlFor="suscripcion_fecha_limite" className="block text-sm font-medium text-slate-700 mb-1">
            Se suspende el servicio el
          </label>
          <input
            id="suscripcion_fecha_limite"
            type="date"
            value={form.fechaLimite}
            onChange={(e) => cambiar("fechaLimite", e.target.value)}
            onBlur={() => setTocados((t) => ({ ...t, fechaLimite: true }))}
            aria-invalid={!!error("fechaLimite")}
            className={`w-full sm:w-64 px-3 py-2 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/30 ${
              error("fechaLimite") ? "border-red-400" : "border-slate-300"
            }`}
          />
          {error("fechaLimite") && (
            <p className="text-xs text-red-500 mt-1">{error("fechaLimite")}</p>
          )}
        </div>
      )}

      {form.estado !== "al_dia" && (
        <div>
          <label htmlFor="suscripcion_mensaje" className="block text-sm font-medium text-slate-700 mb-1">
            Mensaje adicional (opcional)
          </label>
          <textarea
            id="suscripcion_mensaje"
            rows={2}
            maxLength={MENSAJE_MAXIMO}
            value={form.mensaje}
            onChange={(e) => cambiar("mensaje", e.target.value)}
            onBlur={() => setTocados((t) => ({ ...t, mensaje: true }))}
            placeholder="Ej.: Comuníquese al 300 000 0000 para ponerse al día."
            className={`w-full px-3 py-2 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/30 ${
              error("mensaje") ? "border-red-400" : "border-slate-300"
            }`}
          />
          {error("mensaje") && <p className="text-xs text-red-500 mt-1">{error("mensaje")}</p>}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={guardando || sinCambios}
          className={`px-4 py-2 rounded-lg text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 flex items-center gap-2 ${
            confirmandoBloqueo ? "bg-red-600" : "bg-primary"
          }`}
        >
          {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
          {confirmandoBloqueo ? "Confirmar bloqueo" : "Guardar"}
        </button>
      </div>
    </form>
  );
};

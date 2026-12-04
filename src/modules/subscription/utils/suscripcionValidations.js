import { hoyIso } from "../../quotes/utils/quoteStatus";

export const ESTADOS_SUSCRIPCION = [
  { valor: "al_dia", etiqueta: "Al día", detalle: "Uso normal, sin mensajes." },
  {
    valor: "aviso",
    etiqueta: "Aviso de pago",
    detalle: "Todos ven un aviso; el servicio se bloquea solo en la fecha indicada.",
  },
  { valor: "bloqueado", etiqueta: "Bloqueado", detalle: "Bloqueo inmediato para todos menos soporte." },
];

export const MENSAJE_MAXIMO = 500;

/**
 * Diccionario de validadores del formulario de mensualidad, mismo patrón que
 * limiteFacturacionValidations: la fecha solo aplica con aviso. El servidor
 * (actualizar_suscripcion) repite estas reglas.
 */
const validators = {
  estado: (value) =>
    ESTADOS_SUSCRIPCION.some((e) => e.valor === value) ? "" : "Selecciona el estado.",

  fechaLimite: (value, formState, hoy = hoyIso()) => {
    if (formState?.estado !== "aviso") return "";
    if (!value) return "Indica la fecha en que se suspende el servicio.";
    if (value <= hoy)
      return "La fecha debe ser posterior a hoy. Para bloquear ya, elige «Bloqueado».";
    return "";
  },

  mensaje: (value) =>
    String(value ?? "").trim().length > MENSAJE_MAXIMO
      ? `El mensaje no puede superar ${MENSAJE_MAXIMO} caracteres.`
      : "",
};

export const validateSuscripcionField = (name, value, formState) => {
  const validator = validators[name];
  return validator ? validator(value, formState) : "";
};

export const validateSuscripcionForm = (formData) => {
  const errors = {};
  Object.keys(validators).forEach((key) => {
    const error = validateSuscripcionField(key, formData[key], formData);
    if (error) errors[key] = error;
  });
  return errors;
};

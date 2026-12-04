/** "2026-12-15" -> "15 de diciembre de 2026" (sin desfase de zona horaria). */
export const formatearFechaLimite = (fechaIso) =>
  fechaIso
    ? new Date(`${fechaIso}T12:00:00`).toLocaleDateString("es-CO", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

const cuando = (dias) => {
  if (dias === 1) return "mañana";
  if (dias > 1) return `en ${dias} días`;
  return null;
};

/** Frase del banner de aviso: cuándo se suspende el servicio. */
export const textoSuspension = ({ fechaLimite, diasRestantes }) => {
  const fecha = formatearFechaLimite(fechaLimite);
  const relativo = cuando(diasRestantes);
  return `El servicio se suspenderá el ${fecha}${relativo ? ` (${relativo})` : ""}.`;
};

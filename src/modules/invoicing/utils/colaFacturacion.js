import { MINUTOS_OPERACION_ABANDONADA } from "../../orders/utils/facturaIngefactEstado";

// Mismo tope que MAX_REINTENTOS_AUTOMATICOS de la Edge Function
// enviar-factura-ingefact y que obtener_cola_facturacion_ingefact.
export const MAX_REINTENTOS_AUTOMATICOS = 10;

/**
 * Categorías de la cola, en el orden de las pestañas. La clasificación la
 * hace el servidor (obtener_cola_facturacion_ingefact); aquí solo vive cómo
 * se presenta cada una y si tiene sentido ofrecer la acción manual.
 */
export const CATEGORIAS_COLA = [
  {
    clave: "atencion",
    titulo: "Requiere atención",
    descripcion: "La cola automática no los va a resolver: toca enviarlos o anularlos a mano.",
    tono: "rojo",
    accionManual: true,
  },
  {
    clave: "en_cola",
    titulo: "En cola",
    descripcion: "El sistema los está enviando solo, uno a la vez. No hace falta hacer nada.",
    tono: "azul",
    accionManual: false,
  },
  {
    clave: "limite",
    titulo: "Por límite",
    descripcion: "La emisión automática los saltó por el límite de facturación. Se envían a mano si se decide facturarlos.",
    tono: "ambar",
    accionManual: true,
  },
  {
    clave: "sin_intento",
    titulo: "Sin intento",
    descripcion: "Entregados sin factura y sin ningún intento de envío (facturación automática apagada en su momento).",
    tono: "gris",
    accionManual: true,
  },
];

export const CATEGORIA_POR_DEFECTO = CATEGORIAS_COLA[0].clave;

export const getCategoriaCola = (clave) =>
  CATEGORIAS_COLA.find((c) => c.clave === clave) || CATEGORIAS_COLA[0];

const minutosDesde = (fecha, ahora) =>
  Math.floor((ahora - new Date(fecha).getTime()) / 60000);

/**
 * Explica en una frase por qué un pedido está en la cola y qué va a pasar
 * con él. Mismas reglas (y plazos) que usa el servidor para clasificarlo.
 *
 * @param {Object} fila - fila de obtener_cola_facturacion_ingefact
 * @param {number} [ahora] epoch ms, inyectable para pruebas
 * @returns {string}
 */
export function describirMotivoCola(fila, ahora = Date.now()) {
  const facturaVigente = !!fila.ingefact_factura_id && !fila.ingefact_anulado_en;
  const reintentos = fila.ingefact_reintentos || 0;
  const agotados = reintentos >= MAX_REINTENTOS_AUTOMATICOS;
  const enCurso =
    fila.ingefact_en_curso_desde &&
    minutosDesde(fila.ingefact_en_curso_desde, ahora) <= MINUTOS_OPERACION_ABANDONADA;

  if (facturaVigente && fila.estado !== "entregado") {
    const factura = fila.ingefact_numero_factura ? ` ${fila.ingefact_numero_factura}` : "";
    if (fila.ingefact_estado === "anulando" && enCurso) return `Anulando la factura${factura}…`;
    if (fila.ingefact_estado === "encolado" && !agotados) return `Anulación de la factura${factura} en cola.`;
    return `El pedido quedó ${fila.estado} pero la factura${factura} sigue vigente: hay que anularla.${
      fila.ingefact_error ? ` Último error: ${fila.ingefact_error}` : ""
    }`;
  }

  switch (fila.ingefact_estado) {
    case "encolado":
      return agotados
        ? `Se agotaron los ${MAX_REINTENTOS_AUTOMATICOS} intentos automáticos.`
        : "Esperando turno para enviarse a IngeFact.";
    case "facturando":
      return enCurso
        ? "Enviándose a IngeFact en este momento."
        : `Envío sin respuesta desde hace ${minutosDesde(fila.ingefact_en_curso_desde, ahora)} min. Revisar en IngeFact antes de reintentar.`;
    case "error_facturacion":
      if (fila.ingefact_reintentable && !agotados) {
        return `IngeFact estaba ocupado; se reintenta solo (intento ${reintentos} de ${MAX_REINTENTOS_AUTOMATICOS}).`;
      }
      if (agotados) return `Se agotaron los ${MAX_REINTENTOS_AUTOMATICOS} intentos automáticos. ${fila.ingefact_error || ""}`.trim();
      return fila.ingefact_error || "No se pudo emitir la factura.";
    case "limite_alcanzado":
      return fila.ingefact_error || "Saltado por el límite de facturación.";
    default:
      return "Sin ningún intento de facturación.";
  }
}

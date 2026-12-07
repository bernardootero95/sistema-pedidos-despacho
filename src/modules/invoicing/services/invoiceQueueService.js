import { supabase } from "../../../config/supabase";

export const invoiceQueueService = {
  /**
   * Página de la cola de facturación electrónica de una categoría, con el
   * resumen de todas y el consumo del límite. La clasificación la resuelve
   * el RPC obtener_cola_facturacion_ingefact (solo soporte/gerencia).
   *
   * @param {number} page
   * @param {number} limit
   * @param {string} searchTerm - número de pedido, cliente o identificación
   * @param {"atencion"|"en_cola"|"limite"|"sin_intento"} categoria
   */
  async getColaPaginada(page = 1, limit = 10, searchTerm = "", categoria = "atencion") {
    const { data, error } = await supabase.rpc("obtener_cola_facturacion_ingefact", {
      p_categoria: categoria,
      p_busqueda: searchTerm || null,
      p_limite: limit,
      p_desplazamiento: (page - 1) * limit,
    });
    if (error) throw new Error(error.message || "No se pudo cargar la cola de facturación.");

    return {
      data: data.filas,
      total: data.total,
      totalPages: Math.max(1, Math.ceil(data.total / limit)),
      resumen: data.resumen,
      automatica: data.automatica,
      limite: data.limite,
    };
  },
};

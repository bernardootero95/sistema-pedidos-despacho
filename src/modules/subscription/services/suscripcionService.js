import { supabase } from "../../../config/supabase";

/**
 * Estado de la mensualidad de la empresa (aviso / bloqueo por falta de pago).
 * Se lee y escribe solo por RPC: la tabla `suscripcion` no tiene políticas,
 * porque un usuario bloqueado ya no tiene rol pero igual debe poder leerla.
 */
export const suscripcionService = {
  /**
   * Devuelve { estado, fechaLimite, mensaje, bloqueado, diasRestantes }.
   * `bloqueado` es el estado efectivo (incluye la fecha límite vencida).
   */
  async obtenerEstado() {
    const { data, error } = await supabase.rpc("obtener_estado_suscripcion");
    if (error)
      throw new Error("Error al consultar el estado de la mensualidad: " + error.message);
    return mapear(data);
  },

  /** Solo soporte (lo exige el servidor). */
  async actualizar({ estado, fechaLimite, mensaje }) {
    const { data, error } = await supabase.rpc("actualizar_suscripcion", {
      p_estado: estado,
      p_fecha_limite: estado === "aviso" ? fechaLimite : null,
      p_mensaje: mensaje?.trim() || null,
    });
    if (error)
      throw new Error("Error al guardar el estado de la mensualidad: " + error.message);
    return mapear(data);
  },
};

const mapear = (data) => ({
  estado: data?.estado ?? "al_dia",
  fechaLimite: data?.fecha_limite ?? null,
  mensaje: data?.mensaje ?? null,
  bloqueado: !!data?.bloqueado,
  diasRestantes: data?.dias_restantes ?? null,
});

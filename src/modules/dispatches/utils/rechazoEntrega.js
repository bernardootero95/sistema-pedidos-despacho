import { formatearMoneda } from "../../payments/utils/paymentLines";

/**
 * Rechazar un pedido ya pagado registra en el servidor la devolución de todo
 * lo pagado (ver actualizar_estado_entrega_pedido_transaccional). Devuelve el
 * mensaje para confirmarlo antes, o `null` si no hay dinero que devolver.
 */
export const mensajeConfirmarRechazo = (pedido) => {
  const pagado = Number(pedido?.total_pagado) || 0;
  if (pagado <= 0) return null;
  return `El pedido ${pedido.numero_pedido} tiene ${formatearMoneda(pagado)} pagados. Al rechazarlo se registrará la devolución de ese dinero al cliente. ¿Continuar?`;
};

/** Pide la confirmación cuando hace falta. `true` si se puede rechazar. */
export const confirmarRechazo = (pedido) => {
  const mensaje = mensajeConfirmarRechazo(pedido);
  return mensaje === null || window.confirm(mensaje);
};

import { afterEach, describe, expect, it, vi } from "vitest";
import { confirmarRechazo, mensajeConfirmarRechazo } from "./rechazoEntrega";

const pagado = { numero_pedido: "3043", total: "651000.00", total_pagado: "651000.00" };

afterEach(() => vi.restoreAllMocks());

describe("mensajeConfirmarRechazo", () => {
  it("no pide confirmar si no hay nada pagado", () => {
    expect(mensajeConfirmarRechazo({ numero_pedido: "1", total_pagado: "0.00" })).toBeNull();
    expect(mensajeConfirmarRechazo(null)).toBeNull();
  });

  it("menciona el pedido y lo pagado", () => {
    expect(mensajeConfirmarRechazo(pagado)).toContain("3043");
    expect(mensajeConfirmarRechazo(pagado)).toContain("651.000");
  });
});

describe("confirmarRechazo", () => {
  it("deja pasar sin preguntar un pedido sin pagos", () => {
    const confirm = vi.spyOn(window, "confirm");
    expect(confirmarRechazo({ numero_pedido: "1", total_pagado: 0 })).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("respeta la respuesta cuando hay pagos", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(confirmarRechazo(pagado)).toBe(false);
    confirm.mockReturnValue(true);
    expect(confirmarRechazo(pagado)).toBe(true);
  });
});

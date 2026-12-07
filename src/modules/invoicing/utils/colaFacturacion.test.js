import { describe, it, expect } from "vitest";
import { describirMotivoCola, getCategoriaCola, CATEGORIAS_COLA } from "./colaFacturacion";

const AHORA = new Date("2026-12-07T12:00:00Z").getTime();
const haceMinutos = (min) => new Date(AHORA - min * 60 * 1000).toISOString();

describe("describirMotivoCola", () => {
  it("explica un pedido encolado", () => {
    expect(describirMotivoCola({ estado: "entregado", ingefact_estado: "encolado" }, AHORA)).toMatch(/Esperando turno/);
  });

  it("muestra el intento de un error de IngeFact ocupado", () => {
    const fila = {
      estado: "entregado",
      ingefact_estado: "error_facturacion",
      ingefact_reintentable: true,
      ingefact_reintentos: 3,
    };
    expect(describirMotivoCola(fila, AHORA)).toMatch(/intento 3 de 10/);
  });

  it("avisa cuando se agotaron los reintentos", () => {
    const fila = {
      estado: "entregado",
      ingefact_estado: "error_facturacion",
      ingefact_reintentable: true,
      ingefact_reintentos: 10,
      ingefact_error: "Hay otro envío en curso",
    };
    expect(describirMotivoCola(fila, AHORA)).toBe("Se agotaron los 10 intentos automáticos. Hay otro envío en curso");
  });

  it("muestra el error de un rechazo que no se reintenta", () => {
    const fila = { estado: "entregado", ingefact_estado: "error_facturacion", ingefact_error: "Cliente sin correo" };
    expect(describirMotivoCola(fila, AHORA)).toBe("Cliente sin correo");
  });

  it("distingue un envío en curso de uno abandonado", () => {
    const base = { estado: "entregado", ingefact_estado: "facturando" };
    expect(describirMotivoCola({ ...base, ingefact_en_curso_desde: haceMinutos(2) }, AHORA)).toMatch(/en este momento/);
    expect(describirMotivoCola({ ...base, ingefact_en_curso_desde: haceMinutos(45) }, AHORA)).toMatch(/hace 45 min/);
  });

  it("pide anular la factura vigente de un pedido que ya no está entregado", () => {
    const fila = {
      estado: "anulado",
      ingefact_estado: "facturada",
      ingefact_factura_id: "f1",
      ingefact_numero_factura: "FE-12",
    };
    expect(describirMotivoCola(fila, AHORA)).toMatch(/factura FE-12 sigue vigente/);
  });

  it("explica un pedido sin intento", () => {
    expect(describirMotivoCola({ estado: "entregado", ingefact_estado: null }, AHORA)).toMatch(/Sin ningún intento/);
  });
});

describe("getCategoriaCola", () => {
  it("cae en la primera categoría si la clave no existe", () => {
    expect(getCategoriaCola("otra")).toBe(CATEGORIAS_COLA[0]);
    expect(getCategoriaCola("en_cola").accionManual).toBe(false);
  });
});

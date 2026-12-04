import { describe, it, expect } from "vitest";
import { hoyIso, sumarDiasIso } from "../../quotes/utils/quoteStatus";
import { validateSuscripcionField, validateSuscripcionForm } from "./suscripcionValidations";

const hoy = hoyIso();
const manana = sumarDiasIso(hoy, 1);

describe("validateSuscripcionField", () => {
  it("acepta solo estados conocidos", () => {
    expect(validateSuscripcionField("estado", "moroso")).not.toBe("");
    expect(validateSuscripcionField("estado", "bloqueado")).toBe("");
  });

  it("exige fecha posterior a hoy cuando hay aviso", () => {
    const aviso = { estado: "aviso" };
    expect(validateSuscripcionField("fechaLimite", "", aviso)).toBe(
      "Indica la fecha en que se suspende el servicio.",
    );
    expect(validateSuscripcionField("fechaLimite", hoy, aviso)).not.toBe("");
    expect(validateSuscripcionField("fechaLimite", manana, aviso)).toBe("");
  });

  it("no exige fecha si no hay aviso", () => {
    expect(validateSuscripcionField("fechaLimite", "", { estado: "bloqueado" })).toBe("");
    expect(validateSuscripcionField("fechaLimite", "", { estado: "al_dia" })).toBe("");
  });

  it("limita el largo del mensaje", () => {
    expect(validateSuscripcionField("mensaje", "a".repeat(501))).not.toBe("");
    expect(validateSuscripcionField("mensaje", "a".repeat(500))).toBe("");
  });
});

describe("validateSuscripcionForm", () => {
  it("valida el formulario completo", () => {
    expect(validateSuscripcionForm({ estado: "aviso", fechaLimite: "", mensaje: "" })).toEqual({
      fechaLimite: "Indica la fecha en que se suspende el servicio.",
    });
    expect(
      validateSuscripcionForm({ estado: "aviso", fechaLimite: manana, mensaje: "" }),
    ).toEqual({});
    expect(validateSuscripcionForm({ estado: "al_dia", fechaLimite: "", mensaje: "" })).toEqual(
      {},
    );
  });
});

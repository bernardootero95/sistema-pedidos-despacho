import { describe, it, expect } from "vitest";
import { formatearFechaLimite, textoSuspension } from "./avisoSuscripcion";

describe("avisoSuscripcion", () => {
  it("formatea la fecha sin correrse de día", () => {
    expect(formatearFechaLimite("2026-12-01")).toMatch(/^1 de diciembre de 2026$/);
    expect(formatearFechaLimite(null)).toBe("");
  });

  it("arma la frase con el tiempo restante", () => {
    expect(textoSuspension({ fechaLimite: "2026-12-15", diasRestantes: 1 })).toContain(
      "(mañana)",
    );
    expect(textoSuspension({ fechaLimite: "2026-12-15", diasRestantes: 5 })).toContain(
      "(en 5 días)",
    );
    expect(textoSuspension({ fechaLimite: "2026-12-15", diasRestantes: 0 })).not.toContain("(");
  });
});

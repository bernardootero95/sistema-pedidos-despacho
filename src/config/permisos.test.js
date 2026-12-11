import { describe, it, expect } from "vitest";
import { PERMISOS, getPermisosAsignables, tieneAcceso } from "./permisos";

describe("tieneAcceso", () => {
  it("autoriza por rol", () => {
    expect(tieneAcceso({ rol: "gerencia" }, ["gerencia"])).toBe(true);
  });

  it("autoriza por permiso adicional aunque el rol no esté", () => {
    const user = { rol: "vendedor", permisosAdicionales: [PERMISOS.PRODUCTOS_CONSULTAR] };
    expect(tieneAcceso(user, ["soporte"], PERMISOS.PRODUCTOS_CONSULTAR)).toBe(true);
  });

  it("no autoriza sin rol ni permiso", () => {
    expect(tieneAcceso({ rol: "vendedor" }, ["soporte"], PERMISOS.PRODUCTOS_CONSULTAR)).toBe(false);
  });

  it("no autoriza por permisos si la ruta no declara permiso", () => {
    const user = { rol: "vendedor", permisosAdicionales: [PERMISOS.PRODUCTOS_CONSULTAR] };
    expect(tieneAcceso(user, ["soporte"])).toBe(false);
  });

  it("no autoriza sin usuario", () => {
    expect(tieneAcceso(null, ["vendedor"])).toBe(false);
  });
});

describe("getPermisosAsignables", () => {
  it("ofrece consultar catálogo a vendedor y cajera", () => {
    expect(getPermisosAsignables("vendedor").map((p) => p.valor)).toEqual([
      PERMISOS.PRODUCTOS_CONSULTAR,
    ]);
    expect(getPermisosAsignables("cajera")).toHaveLength(1);
  });

  it("no lo ofrece a quien ya lo trae por rol", () => {
    expect(getPermisosAsignables("despachador")).toEqual([]);
  });

  it("no ofrece nada a soporte ni gerencia", () => {
    expect(getPermisosAsignables("soporte")).toEqual([]);
    expect(getPermisosAsignables("gerencia")).toEqual([]);
  });
});

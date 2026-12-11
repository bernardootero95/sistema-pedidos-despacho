import { describe, it, expect } from "vitest";
import {
  alternarPermiso,
  puedeEditarPermisos,
  validatePermisosUsuario,
} from "./permisosUsuarioValidations";

const CONSULTAR = "productos.consultar";

describe("validatePermisosUsuario", () => {
  it("acepta un permiso asignable al rol", () => {
    expect(validatePermisosUsuario([CONSULTAR], { rol: "vendedor" })).toBe("");
  });

  it("acepta la lista vacía (quitar todos)", () => {
    expect(validatePermisosUsuario([], { rol: "vendedor" })).toBe("");
  });

  it("rechaza un permiso fuera del catálogo", () => {
    expect(validatePermisosUsuario(["inventado"], { rol: "vendedor" })).not.toBe("");
  });

  it("rechaza un permiso que el rol ya trae", () => {
    expect(validatePermisosUsuario([CONSULTAR], { rol: "despachador" })).not.toBe("");
  });
});

describe("alternarPermiso", () => {
  it("agrega y quita sin duplicar", () => {
    expect(alternarPermiso([], CONSULTAR)).toEqual([CONSULTAR]);
    expect(alternarPermiso([CONSULTAR], CONSULTAR)).toEqual([]);
  });
});

describe("puedeEditarPermisos", () => {
  const gerente = { id: "g1", rol: "gerencia" };
  const vendedor = { id: "v1", roles: { nombre: "vendedor" } };

  it("gerencia puede editar a un vendedor", () => {
    expect(puedeEditarPermisos(gerente, vendedor)).toBe(true);
  });

  it("nadie edita sus propios permisos", () => {
    expect(puedeEditarPermisos(gerente, { id: "g1", roles: { nombre: "vendedor" } })).toBe(false);
  });

  it("no se editan permisos de soporte/gerencia", () => {
    expect(puedeEditarPermisos(gerente, { id: "s1", roles: { nombre: "soporte" } })).toBe(false);
  });

  it("un vendedor no puede editar permisos", () => {
    expect(puedeEditarPermisos({ id: "v2", rol: "vendedor" }, vendedor)).toBe(false);
  });
});

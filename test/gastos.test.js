// Tests de los gastos (compras de materia prima, insumos…).
//
//   node --test
//
// Convención: cada test dice QUÉ regla protege, no cómo está escrita.

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.SUPABASE_URL = "https://base.test";
process.env.SUPABASE_SECRET_KEY = "clave-de-prueba";
process.env.ADMIN_TOKEN = "token-admin-de-prueba";

const { limpiarGasto } = require("../backend/functions/admin-gastos.js");

test("un gasto válido se guarda prolijo, con centavos", () => {
  const { gasto, error } = limpiarGasto({ fecha: "2026-12-03", concepto: "  5 kg   de café ", categoria: "materia_prima", monto: "45000.505" });
  assert.equal(error, undefined);
  assert.deepEqual(gasto, { fecha: "2026-12-03", concepto: "5 kg de café", categoria: "materia_prima", monto: 45000.51 });
});

test("un gasto sin monto, sin concepto o con fecha rara no se guarda", () => {
  assert.ok(limpiarGasto({ fecha: "2026-12-03", concepto: "Café", monto: 0 }).error);
  assert.ok(limpiarGasto({ fecha: "2026-12-03", concepto: "  ", monto: 100 }).error);
  assert.ok(limpiarGasto({ fecha: "03/12/2026", concepto: "Café", monto: 100 }).error);
});

test("corregir un gasto toca solo lo que viene", () => {
  assert.deepEqual(limpiarGasto({ monto: 1200 }, true).gasto, { monto: 1200 });
  assert.equal(limpiarGasto({ categoria: "" }, true).gasto.categoria, "otros");
});

// Tests del resumen público para el widget del iPhone: etapas, ventas por día
// (hora argentina), stock bajo, y que no salga ningún dato de clientes.
//
//   node --test

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resumenWidget, unidades } = require("../backend/lib/widget.js");

const ahora = Date.parse("2026-12-15T15:00:00Z"); // 12:00 en Argentina

const cliente = { nombre: "Ana Pérez", email: "ana@ejemplo.com", telefono: "221555", direccion: "Calle 1" };

test("cuenta las etapas como el panel y lista los por preparar del más viejo al más nuevo", () => {
  const r = resumenWidget({
    ahora,
    abiertos: [
      { numero: 9, estado: "aprobado", estado_entrega: "preparando", origen: "mercadopago", creado: "2026-12-14T10:00:00Z", items: [{ nombre: "Brasil - Pack x5", qty: 2 }], envio: { metodo: "envio", ...cliente } },
      { numero: 7, estado: "aprobado", estado_entrega: "pendiente", origen: "whatsapp", creado: "2026-12-12T10:00:00Z", items: [{ nombre: "Perú", qty: 1, unidades: 3 }], envio: { metodo: "retiro" } },
      { numero: 8, estado: "aprobado", estado_entrega: "despachado", origen: "mercadopago", creado: "2026-12-13T10:00:00Z" },
      { numero: 10, estado: "pendiente", origen: "whatsapp", creado: "2026-12-15T10:00:00Z" },
      { numero: 11, estado: "pendiente", origen: "mercadopago", creado: "2026-12-15T11:00:00Z" },
    ],
  });
  assert.equal(r.porPreparar, 2);
  assert.equal(r.porCobrar, 1, "un pendiente de Mercado Pago es un carrito, no se cobra a mano");
  assert.equal(r.enCamino, 1);
  assert.deepEqual(r.preparar.map((p) => [p.numero, p.unidades, p.entrega]), [[7, 3, "Retiro"], [9, 10, "Envío"]]);
  const texto = JSON.stringify(r);
  for (const dato of Object.values(cliente)) assert.ok(!texto.includes(dato), `no debe salir ${dato}`);
});

test("las ventas se agrupan por día de Argentina, los últimos 7", () => {
  const r = resumenWidget({
    ahora,
    recientes: [
      { estado: "aprobado", creado: "2026-12-15T13:00:00Z", total: 10000 },
      { estado: "aprobado", creado: "2026-12-15T02:00:00Z", total: 5000 }, // 23 h del 14 en Argentina
      { estado: "aprobado", creado: "2026-12-01T12:00:00Z", total: 99999 }, // fuera de la semana
    ],
  });
  assert.deepEqual(r.hoy, { monto: 10000, ventas: 1 });
  assert.deepEqual(r.semana, { monto: 15000, ventas: 2 });
  assert.equal(r.dias.length, 7);
  assert.equal(r.dias[6].dia, "2026-12-15");
  assert.equal(r.dias[5].monto, 5000);
});

test("stock bajo: activos, no descontinuados, hasta 5, el más corto primero", () => {
  const r = resumenWidget({
    ahora,
    productos: [
      { nombre: "Colombia", stock: 4, activo: true },
      { nombre: "Perú", stock: 0, activo: true },
      { nombre: "Kenia", stock: 2, activo: false },
      { nombre: "Brasil", stock: 1, activo: true, descontinuado: true },
      { nombre: "Etiopía", stock: 30, activo: true },
    ],
  });
  assert.deepEqual(r.stockBajo, [{ nombre: "Perú", stock: 0 }, { nombre: "Colombia", stock: 4 }]);
});

test("unidades: un pack x5 son 5", () => {
  assert.equal(unidades([{ nombre: "Andino · Pack x5", qty: 1 }, { nombre: "Taza", qty: 2 }]), 7);
});

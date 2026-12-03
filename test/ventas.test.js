// Tests de /api/ventas: lo que una app de finanzas anota de cada pedido
// aprobado, y que sin la clave no se lee nada. No tocan la red.
//
//   node --test

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.SUPABASE_URL = "https://base.test";
process.env.SUPABASE_SECRET_KEY = "clave-de-prueba";

const { ventaDePedido } = require("../backend/lib/ventas.js");
const ventas = require("../backend/functions/ventas.js").handler;

// Los % de Mercado Pago salen de la base; acá, unos de ejemplo.
const cfg = { comisionMp: 6, comisionMpMetodos: { credito: 8, debito: 0 } };

const pedidoMp = {
  id: "p1", numero: 42, creado: "2026-12-01T15:00:00Z", total: 25000,
  origen: "mercadopago", metodo_pago: "mercadopago", mp_metodo: "credito",
  envio: { metodo: "envio" }, envio_costo: 4000, envio_costo_real: 3500,
  items: [{ nombre: "Café de especialidad", qty: 2 }],
};

test("la venta lleva el total cobrado, la comisión de Mercado Pago y lo que salió el envío", () => {
  const v = ventaDePedido(pedidoMp, cfg);
  assert.equal(v.total, 25000);
  assert.equal(v.comision, 2000, "8 % de crédito sobre el total, envío incluido");
  assert.equal(v.envio, 3500, "lo pagado de verdad gana sobre lo cobrado");
  assert.equal(v.canal, "Mercado Pago");
  assert.equal(v.numero, 42);
  assert.equal(v.detalle, "2× Café de especialidad");
});

test("sin Mercado Pago no hay comisión, y con retiro no hay envío", () => {
  const v = ventaDePedido({ ...pedidoMp, origen: "whatsapp", envio: { metodo: "retiro" } }, cfg);
  assert.equal(v.comision, 0);
  assert.equal(v.envio, 0);
  assert.equal(v.canal, "WhatsApp");
});

test("un método sin % propio paga el promedio de Mercado Pago", () => {
  assert.equal(ventaDePedido({ ...pedidoMp, mp_metodo: "debito" }, cfg).comision, 1500);
});

test("lo vendido cuesta lo congelado en cada línea al venderse", () => {
  const v = ventaDePedido({ ...pedidoMp, items: [
    { nombre: "Café", qty: 2, costo_linea: 6000 },
    { nombre: "Drip bags x5", qty: 1, costo_linea: 1500 },
  ] }, cfg);
  assert.equal(v.costo, 7500);
  assert.equal(v.costoCompleto, true);
});

test("un pedido viejo sin costo congelado usa el costo de hoy del producto", () => {
  const productos = [{ id: "taza", tipo: "simple", costo: 1000, presentaciones: [{ id: "u", unidades_stock: 1 }] }];
  const v = ventaDePedido({ ...pedidoMp, items: [{ nombre: "Taza", producto_id: "taza", presentacion_id: "u", qty: 3 }] }, cfg, productos);
  assert.equal(v.costo, 3000);
  assert.equal(v.costoCompleto, true);
});

test("si una línea no tiene costo conocido, el costo sale marcado como incompleto", () => {
  const v = ventaDePedido({ ...pedidoMp, items: [
    { nombre: "Café", qty: 1, costo_linea: 500 },
    { nombre: "Armado a medida", qty: 1 },
  ] }, cfg);
  assert.equal(v.costo, 500);
  assert.equal(v.costoCompleto, false);
});

test("sin el costo real anotado, el envío es lo que se cobró", () => {
  assert.equal(ventaDePedido({ ...pedidoMp, envio_costo_real: null }, cfg).envio, 4000);
});

test("sin VENTAS_TOKEN está apagada, y con otra clave no se lee nada", async () => {
  delete process.env.VENTAS_TOKEN;
  assert.equal((await ventas({ httpMethod: "GET", headers: {} })).statusCode, 503);
  process.env.VENTAS_TOKEN = "clave-ventas-de-prueba";
  const otra = await ventas({ httpMethod: "GET", headers: { authorization: "Bearer otra-clave-de-prueba!" } });
  assert.equal(otra.statusCode, 401);
  assert.equal((await ventas({ httpMethod: "POST", headers: {} })).statusCode, 405);
});

// Una venta aprobada de la tienda en el formato que lee una app de finanzas
// (GET /api/ventas): lo que entró, la comisión de Mercado Pago y lo que salió
// el envío. Puro, sin red: se prueba sin Supabase.

const { comisionMpDe } = require("../../public/motor.js");

const CANALES = {
  mercadopago: "Mercado Pago",
  modo: "MODO",
  whatsapp: "WhatsApp",
  mayorista: "Mayorista",
  directa: "Venta directa",
};

function ventaDePedido(pedido, cfg) {
  const items = Array.isArray(pedido.items) ? pedido.items : [];
  // El envío solo es un gasto si hubo envío; con retiro no salió nada. Lo
  // que se pagó de verdad, si está anotado; si no, lo que se cobró.
  const conEnvio = Boolean(pedido.envio && pedido.envio.metodo === "envio");
  const envio = conEnvio ? Math.round(Number(pedido.envio_costo_real ?? pedido.envio_costo) || 0) : 0;
  return {
    id: pedido.id,
    numero: pedido.numero ?? null,
    fecha: pedido.creado,
    total: Math.round(Number(pedido.total) || 0),
    canal: CANALES[pedido.origen] || pedido.origen || "Tienda",
    comision: Math.round(Number(comisionMpDe(pedido, cfg)) || 0),
    envio,
    detalle: items.map((i) => `${i.qty ?? i.unidades ?? 1}× ${i.nombre}`).join(", "),
  };
}

module.exports = { ventaDePedido, CANALES };

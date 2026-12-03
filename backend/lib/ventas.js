// Una venta aprobada de la tienda en el formato que lee una app de finanzas
// (GET /api/ventas): lo que entró, la comisión de Mercado Pago, lo que salió
// el envío y lo que costó lo vendido. Puro, sin red: se prueba sin Supabase.

const { comisionMpDe } = require("../../public/motor.js");
const { costoDeLinea } = require("./costos.js");

const CANALES = {
  mercadopago: "Mercado Pago",
  modo: "MODO",
  whatsapp: "WhatsApp",
  mayorista: "Mayorista",
  directa: "Venta directa",
};

// Lo que costó lo vendido (café, insumos, mercadería), con la misma cuenta que
// el costo de cada pedido en el panel: el costo congelado de cada línea al
// venderse y, si un pedido viejo no lo tiene, el de hoy del producto. Sin la
// comisión ni el envío, que van aparte. `completo` es false si alguna línea no
// tiene costo conocido: entonces el costo real es mayor.
function costoDePedido(pedido, productos, cfg) {
  let costo = 0;
  let completo = true;
  for (const item of Array.isArray(pedido.items) ? pedido.items : []) {
    let linea = item.costo_linea != null ? Number(item.costo_linea) : null;
    if (linea == null && productos && cfg) {
      const producto = productos.find((p) => p.id === item.producto_id);
      const presentacion = producto && (producto.presentaciones || []).find((x) => x.id === item.presentacion_id);
      linea = costoDeLinea(producto, presentacion, item.qty, cfg);
    }
    if (linea != null && Number.isFinite(linea)) costo += linea;
    else completo = false;
  }
  return { costo: Math.round(costo), completo };
}

function ventaDePedido(pedido, cfg, productos) {
  const items = Array.isArray(pedido.items) ? pedido.items : [];
  const { costo, completo } = costoDePedido(pedido, productos, cfg);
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
    costo,
    costoCompleto: completo,
    detalle: items.map((i) => `${i.qty ?? i.unidades ?? 1}× ${i.nombre}`).join(", "),
  };
}

module.exports = { ventaDePedido, costoDePedido, CANALES };

// GET /api/ventas?desde=AAAA-MM-DD → { moneda, desde, completo, ventas: [...] }
// Solo lectura: los pedidos aprobados desde esa fecha (por defecto, el último
// mes), con la comisión de Mercado Pago, lo que costó el envío y lo que costó
// lo vendido, para que una
// app de finanzas los anote sola. Pide `Authorization: Bearer <VENTAS_TOKEN>`;
// sin VENTAS_TOKEN está apagada. No sirve para cambiar nada.

const crypto = require("node:crypto");
const { sb, obtenerCatalogo } = require("../lib/supabase.js");
const { obtenerCostos } = require("../lib/costos.js");
const { ventaDePedido } = require("../lib/ventas.js");

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const responder = (statusCode, cuerpo) => ({ statusCode, headers, body: JSON.stringify(cuerpo) });

function autorizado(event) {
  const esperado = Buffer.from(process.env.VENTAS_TOKEN || "");
  const recibido = Buffer.from(String(event.headers.authorization || "").replace(/^Bearer\s+/i, ""));
  if (!esperado.length || esperado.length !== recibido.length) return false;
  return crypto.timingSafeEqual(esperado, recibido);
}

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") return responder(405, { error: "Método no permitido" });
  if (!process.env.VENTAS_TOKEN) return responder(503, { error: "La lectura de ventas no está configurada" });
  if (!autorizado(event)) return responder(401, { error: "Clave incorrecta" });

  const pedida = (event.queryStringParameters || {}).desde || "";
  const desde = /^\d{4}-\d{2}-\d{2}$/.test(pedida)
    ? pedida
    : new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    // El catálogo, para el costo de hoy de los pedidos viejos sin costo
    // congelado. Si falla, esos pedidos salen con el costo incompleto.
    const [{ cfg }, productos] = await Promise.all([obtenerCostos(), obtenerCatalogo().catch(() => null)]);
    const ventas = [];
    // Supabase devuelve hasta 1000 filas por pedido: de a páginas.
    for (let offset = 0; ; offset += 1000) {
      const pagina = await sb(
        "pedidos?select=id,numero,creado,total,origen,metodo_pago,mp_metodo,envio,envio_costo,envio_costo_real,items" +
          `&estado=eq.aprobado&creado=gte.${desde}&order=creado.asc,id.asc&limit=1000&offset=${offset}`
      );
      for (const pedido of pagina) ventas.push(ventaDePedido(pedido, cfg, productos));
      if (pagina.length < 1000) break;
    }
    return responder(200, { moneda: "ARS", desde, completo: true, ventas });
  } catch (err) {
    console.error("ventas:", err.message);
    return responder(500, { error: "No se pudieron leer las ventas" });
  }
};

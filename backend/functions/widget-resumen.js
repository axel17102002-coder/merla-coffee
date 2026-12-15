// GET /api/widget-resumen → lo que muestra el widget de Merla en el iPhone:
// pedidos por cobrar / por preparar / en camino, ventas de hoy y de la semana,
// y el stock bajo. Es PÚBLICO a propósito (el widget no guarda la clave de
// admin), por eso solo lleva cantidades y montos: ver backend/lib/widget.js.

const { sb } = require("../lib/supabase.js");
const { resumenWidget } = require("../lib/widget.js");

const headers = {
  "Content-Type": "application/json",
  "Cache-Control": "public, max-age=60",
  "Access-Control-Allow-Origin": "*",
};

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") return { statusCode: 405, headers, body: JSON.stringify({ error: "Método no permitido" }) };
  const ahora = Date.now();
  const desde = new Date(ahora - 8 * 86400000).toISOString();
  try {
    const campos = "numero,estado,estado_entrega,origen,creado,total,items,envio";
    const [abiertos, recientes, productos] = await Promise.all([
      sb(`pedidos?select=${campos}&or=(estado.eq.pendiente,and(estado.eq.aprobado,estado_entrega.neq.entregado))&order=creado.asc&limit=500`),
      sb(`pedidos?select=estado,creado,total&estado=eq.aprobado&creado=gte.${desde}&limit=1000`),
      // Sin la columna descontinuado (migración sin correr), igual anda
      sb("productos?select=nombre,stock,activo,descontinuado").catch(() => sb("productos?select=nombre,stock,activo")),
    ]);
    return { statusCode: 200, headers, body: JSON.stringify(resumenWidget({ abiertos, recientes, productos, ahora })) };
  } catch (err) {
    console.error("widget-resumen:", err.message);
    return { statusCode: 502, headers: { ...headers, "Cache-Control": "no-store" }, body: JSON.stringify({ error: "No se pudo armar el resumen" }) };
  }
};

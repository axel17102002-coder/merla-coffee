// Administración protegida de gastos (compras de materia prima, insumos,
// envíos, publicidad…). Insights los resta de lo cobrado (caja del período).
//
//   GET                                   → { gastos: [...] } (más nuevos primero, hasta 2000)
//   POST { fecha, concepto, categoria, monto, notas? } → crea un gasto
//   PATCH { id, ...campos }               → corrige un gasto
//   DELETE ?id=<uuid>                     → borra un gasto

const { sb } = require("../lib/supabase.js");
const { esAdmin, respuestaNoAutorizado } = require("../lib/admin.js");

const MIGRACION = "Falta correr supabase/migracion-gastos.sql en Supabase (SQL Editor).";
const faltaTabla = (err) => /gastos/.test(String(err && err.message)) && /(does not exist|PGRST20|schema cache)/i.test(String(err && err.message));

const texto = (v, max) => {
  const t = String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return t || null;
};

// Valida y normaliza los campos que vengan. `parcial` = PATCH (solo los presentes).
function limpiarGasto(b, parcial = false) {
  const g = {};
  if (!parcial || b.fecha !== undefined) {
    const fecha = String(b.fecha || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(new Date(`${fecha}T12:00:00Z`))) return { error: "Fecha inválida" };
    g.fecha = fecha;
  }
  if (!parcial || b.concepto !== undefined) {
    g.concepto = texto(b.concepto, 120);
    if (!g.concepto) return { error: "Escribí en qué se gastó" };
  }
  if (!parcial || b.categoria !== undefined) g.categoria = texto(b.categoria, 40) || "otros";
  if (!parcial || b.monto !== undefined) {
    const monto = Math.round(Number(b.monto) * 100) / 100;
    if (!(monto > 0)) return { error: "El monto tiene que ser mayor a 0" };
    g.monto = monto;
  }
  if (b.notas !== undefined) g.notas = texto(b.notas, 300);
  return { gasto: g };
}

exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (!esAdmin(event)) return respuestaNoAutorizado();
  const responder = (statusCode, cuerpo) => ({ statusCode, headers, body: JSON.stringify(cuerpo) });

  try {
    if (event.httpMethod === "GET") {
      const gastos = await sb("gastos?select=*&order=fecha.desc,creado.desc&limit=2000");
      return responder(200, { gastos });
    }

    if (event.httpMethod === "POST") {
      const { gasto, error } = limpiarGasto(JSON.parse(event.body || "{}"));
      if (error) return responder(400, { error });
      const [fila] = await sb("gastos", { method: "POST", headers: { Prefer: "return=representation" }, body: gasto });
      return responder(201, { gasto: fila });
    }

    if (event.httpMethod === "PATCH") {
      const body = JSON.parse(event.body || "{}");
      if (!body.id) return responder(400, { error: "Falta el gasto" });
      const { gasto, error } = limpiarGasto(body, true);
      if (error) return responder(400, { error });
      if (!Object.keys(gasto).length) return responder(400, { error: "No hay nada para actualizar" });
      const [fila] = await sb(`gastos?id=eq.${encodeURIComponent(body.id)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: gasto });
      if (!fila) return responder(404, { error: "Gasto inexistente" });
      return responder(200, { gasto: fila });
    }

    if (event.httpMethod === "DELETE") {
      const id = (event.queryStringParameters || {}).id;
      if (!id) return responder(400, { error: "Falta el gasto" });
      await sb(`gastos?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
      return responder(200, { ok: true });
    }

    return responder(405, { error: "Método no permitido" });
  } catch (err) {
    if (faltaTabla(err)) return responder(409, { error: MIGRACION, faltaMigracion: true });
    console.error("admin-gastos:", err);
    return responder(502, { error: "No se pudieron gestionar los gastos" });
  }
};

exports.limpiarGasto = limpiarGasto;

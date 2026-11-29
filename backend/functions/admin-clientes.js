// CRM protegido para /admin → Clientes.
//
//   GET                              → { clientes, resumen, tieneMigracion }
//   GET ?id=<uuid>&email=...&tel=... → { cliente, pedidos, presupuestos, interacciones }
//   POST { nombre, ... }             → crea un contacto / lead (mayorista, cafetería, etc.)
//   POST { accion:"interaccion", cliente_id, tipo, texto, proximo_contacto?, etapa? }
//   POST { accion:"puntos", cliente_id, delta, motivo }
//   PATCH { id?, ...campos }         → edita un cliente (o lo crea si venía solo de pedidos)
//   DELETE ?id=<uuid> | ?interaccion_id=<uuid>

const { sb } = require("../lib/supabase.js");
const { esAdmin, respuestaNoAutorizado } = require("../lib/admin.js");
const {
  TIPOS_CLIENTE,
  ETAPAS_CRM,
  TIPOS_INTERACCION,
  normalizarEmail,
  normalizarTel,
  normalizarEtiquetas,
  construirDirectorio,
} = require("../lib/crm.js");

const FALTA = "Falta correr supabase/migracion-crm.sql en Supabase";
const texto = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const esUuid = (v) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const sinMigracion = (err) => /PGRST204|PGRST205|column .* does not exist|cliente_interacciones|clientes_tipo_check|clientes_etapa_check/.test(String(err && err.message));

const TIPOS_VALIDOS = TIPOS_CLIENTE.map((t) => t.clave);
const ETAPAS_VALIDAS = ETAPAS_CRM.map((e) => e.clave);
const INTER_VALIDAS = TIPOS_INTERACCION.map((i) => i.clave);

// Lee `clientes` tolerando que todavía no se haya corrido migracion-crm.sql
async function traerClientes() {
  try {
    const filas = await sb("clientes?select=id,email,puntos,nombre,empresa,telefono,instagram,ciudad,provincia,tipo,etapa,etiquetas,notas,proximo_contacto,creado,actualizado&order=creado.desc&limit=2000");
    return { filas, tieneMigracion: true };
  } catch (err) {
    if (!sinMigracion(err)) throw err;
    const filas = await sb("clientes?select=id,email,puntos,creado&order=creado.desc&limit=2000");
    return { filas, tieneMigracion: false };
  }
}

async function traerPresupuestosSeguro() {
  try {
    return await sb("presupuestos?select=id,numero,token,cliente_nombre,cliente_email,cliente_telefono,total,estado,creado,actualizado,validez_dias&order=creado.desc&limit=500");
  } catch {
    return [];
  }
}

async function traerConteoInteracciones() {
  try {
    const filas = await sb("cliente_interacciones?select=cliente_id&limit=5000");
    const mapa = {};
    for (const f of filas || []) mapa[f.cliente_id] = (mapa[f.cliente_id] || 0) + 1;
    return mapa;
  } catch {
    return {};
  }
}

function validarCamposCliente(body, { parcial = false } = {}) {
  const cambios = {};
  if (!parcial || "nombre" in body) cambios.nombre = texto(body.nombre, 120) || null;
  if (!parcial || "empresa" in body) cambios.empresa = texto(body.empresa, 120) || null;
  if (!parcial || "email" in body) {
    const em = normalizarEmail(body.email);
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return { error: "El email no es válido" };
    cambios.email = em || null;
  }
  if (!parcial || "telefono" in body) cambios.telefono = texto(body.telefono, 40) || null;
  if (!parcial || "instagram" in body) cambios.instagram = texto(body.instagram, 60).replace(/^@/, "") || null;
  if (!parcial || "ciudad" in body) cambios.ciudad = texto(body.ciudad, 80) || null;
  if (!parcial || "provincia" in body) cambios.provincia = texto(body.provincia, 80) || null;
  if (!parcial || "tipo" in body) {
    const t = String(body.tipo || "minorista");
    if (!TIPOS_VALIDOS.includes(t)) return { error: "Tipo de cliente inválido" };
    cambios.tipo = t;
  }
  if (!parcial || "etapa" in body) {
    const e = String(body.etapa || "prospecto");
    if (!ETAPAS_VALIDAS.includes(e)) return { error: "Etapa comercial inválida" };
    cambios.etapa = e;
  }
  if (!parcial || "etiquetas" in body) {
    cambios.etiquetas = normalizarEtiquetas(body.etiquetas);
  }
  if (!parcial || "notas" in body) cambios.notas = texto(body.notas, 2000) || null;
  if (!parcial || "proximo_contacto" in body) {
    const f = String(body.proximo_contacto || "").trim();
    if (f && !esFecha(f)) return { error: "Fecha de próximo contacto inválida (AAAA-MM-DD)" };
    cambios.proximo_contacto = f || null;
  }
  if (!parcial && !cambios.nombre && !cambios.empresa && !cambios.email && !cambios.telefono) {
    return { error: "Cargá al menos el nombre, la empresa, el email o el teléfono" };
  }
  return { cambios };
}

// Busca si ya existe una fila en `clientes` por id o por email; si no existe, la crea
async function asegurarCliente(body) {
  if (esUuid(body.id || body.cliente_id)) {
    const id = body.id || body.cliente_id;
    const [existente] = await sb(`clientes?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
    if (existente) return existente;
  }
  const em = normalizarEmail(body.email);
  if (em) {
    const [porEmail] = await sb(`clientes?email=eq.${encodeURIComponent(em)}&select=*&limit=1`);
    if (porEmail) return porEmail;
  }
  const { cambios, error } = validarCamposCliente(body, { parcial: false });
  if (error) throw Object.assign(new Error(error), { status: 400 });
  const [creado] = await sb("clientes", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: { ...cambios, actualizado: new Date().toISOString() },
  });
  return creado;
}

exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const responder = (statusCode, datos) => ({ statusCode, headers, body: JSON.stringify(datos) });
  if (!esAdmin(event)) return respuestaNoAutorizado();

  try {
    if (event.httpMethod === "GET") {
      const q = event.queryStringParameters || {};

      // Detalle de un cliente puntual: historial de pedidos, presupuestos e interacciones
      if (q.detalle === "1") {
        const id = esUuid(q.id) ? q.id : null;
        const email = normalizarEmail(q.email);
        const tel = normalizarTel(q.tel);
        const nombre = texto(q.nombre, 120).toLowerCase();

        const [pedidosTodos, presusTodos, interacciones] = await Promise.all([
          sb("pedidos?select=id,numero,origen,items,total,estado,creado,envio,cliente_email,puntos_ganados,puntos_canjeados&order=creado.desc&limit=1000"),
          traerPresupuestosSeguro(),
          id ? sb(`cliente_interacciones?cliente_id=eq.${encodeURIComponent(id)}&select=*&order=creado.desc&limit=100`).catch(() => []) : [],
        ]);

        const coincide = (em, t, nom) => {
          if (email && normalizarEmail(em) === email) return true;
          if (tel && normalizarTel(t) === tel) return true;
          if (!email && !tel && nombre && texto(nom, 120).toLowerCase() === nombre) return true;
          return false;
        };

        const pedidos = (pedidosTodos || []).filter((p) => coincide(p.cliente_email, p.envio && p.envio.telefono, p.envio && p.envio.nombre));
        const presupuestos = (presusTodos || []).filter((pr) => coincide(pr.cliente_email, pr.cliente_telefono, pr.cliente_nombre));
        return responder(200, { pedidos, presupuestos, interacciones });
      }

      // Listado completo del CRM
      const [{ filas, tieneMigracion }, pedidos, presupuestos, interaccionesPorCliente] = await Promise.all([
        traerClientes(),
        sb("pedidos?select=id,numero,origen,items,total,estado,creado,envio,cliente_email&order=creado.desc&limit=2000"),
        traerPresupuestosSeguro(),
        traerConteoInteracciones(),
      ]);

      const { clientes, resumen } = construirDirectorio({
        clientes: filas,
        pedidos,
        presupuestos,
        interaccionesPorCliente,
      });

      return responder(200, { clientes, resumen, tieneMigracion });
    }

    if (event.httpMethod === "POST") {
      const body = JSON.parse(event.body || "{}");

      // 1) Registrar una interacción (nota, WhatsApp, llamada, mail, muestra)
      if (body.accion === "interaccion") {
        const tipo = String(body.tipo || "nota");
        const txt = texto(body.texto, 1000);
        if (!INTER_VALIDAS.includes(tipo)) return responder(400, { error: "Tipo de interacción inválido" });
        if (!txt) return responder(400, { error: "Escribí el detalle de la interacción" });

        const cliente = await asegurarCliente(body);
        const [interaccion] = await sb("cliente_interacciones", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: { cliente_id: cliente.id, tipo, texto: txt },
        });

        // Opcionalmente actualiza próximo contacto o etapa en el mismo paso
        const extra = { actualizado: new Date().toISOString() };
        if ("proximo_contacto" in body) {
          const f = String(body.proximo_contacto || "").trim();
          if (f && !esFecha(f)) return responder(400, { error: "Fecha de próximo contacto inválida" });
          extra.proximo_contacto = f || null;
        }
        if (body.etapa && ETAPAS_VALIDAS.includes(body.etapa)) extra.etapa = body.etapa;
        const [actualizado] = await sb(`clientes?id=eq.${encodeURIComponent(cliente.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: extra,
        });

        return responder(201, { interaccion, cliente: actualizado || cliente });
      }

      // 2) Ajuste manual de puntos Club Merla (suma o resta con nota en historial)
      if (body.accion === "puntos") {
        const delta = Math.round(Number(body.delta));
        const motivo = texto(body.motivo, 300) || "Ajuste manual desde CRM";
        if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 100000) {
          return responder(400, { error: "Indicá cuántos puntos sumar o restar (distinto de 0)" });
        }
        const cliente = await asegurarCliente(body);
        const nuevos = Math.max(0, (Number(cliente.puntos) || 0) + delta);
        const [actualizado] = await sb(`clientes?id=eq.${encodeURIComponent(cliente.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: { puntos: nuevos, actualizado: new Date().toISOString() },
        });
        const signo = delta > 0 ? `+${delta}` : String(delta);
        await sb("cliente_interacciones", {
          method: "POST",
          headers: { Prefer: "return=minimal" },
          body: { cliente_id: cliente.id, tipo: "nota", texto: `Puntos Club Merla: ${signo} pts (saldo ${nuevos}) — ${motivo}` },
        }).catch(() => {});
        return responder(200, { ok: true, puntos: nuevos, cliente: actualizado || { ...cliente, puntos: nuevos } });
      }

      // 3) Alta de nuevo contacto / lead
      const { cambios, error } = validarCamposCliente(body, { parcial: false });
      if (error) return responder(400, { error });
      if (cambios.email) {
        const [ya] = await sb(`clientes?email=eq.${encodeURIComponent(cambios.email)}&select=id&limit=1`);
        if (ya) return responder(409, { error: "Ya existe un cliente con ese email (buscalo en la lista para editarlo)" });
      }
      const [cliente] = await sb("clientes", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: { ...cambios, actualizado: new Date().toISOString() },
      });
      return responder(201, { cliente });
    }

    if (event.httpMethod === "PATCH") {
      const body = JSON.parse(event.body || "{}");
      const { cambios, error } = validarCamposCliente(body, { parcial: true });
      if (error) return responder(400, { error });

      // Si el contacto venía solo de pedidos/presupuestos (sin fila aún), lo creamos
      if (!esUuid(body.id)) {
        const cliente = await asegurarCliente(body);
        const [actualizado] = await sb(`clientes?id=eq.${encodeURIComponent(cliente.id)}`, {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: { ...cambios, actualizado: new Date().toISOString() },
        });
        return responder(200, { cliente: actualizado || cliente });
      }

      const [cliente] = await sb(`clientes?id=eq.${encodeURIComponent(body.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: { ...cambios, actualizado: new Date().toISOString() },
      });
      if (!cliente) return responder(404, { error: "Cliente inexistente" });
      return responder(200, { cliente });
    }

    if (event.httpMethod === "DELETE") {
      const q = event.queryStringParameters || {};
      if (esUuid(q.interaccion_id)) {
        await sb(`cliente_interacciones?id=eq.${encodeURIComponent(q.interaccion_id)}`, { method: "DELETE" });
        return responder(200, { ok: true });
      }
      if (esUuid(q.id)) {
        await sb(`clientes?id=eq.${encodeURIComponent(q.id)}`, { method: "DELETE" });
        return responder(200, { ok: true });
      }
      return responder(400, { error: "Falta el id a eliminar" });
    }

    return responder(405, { error: "Método no permitido" });
  } catch (err) {
    if (err && err.status === 400) return responder(400, { error: err.message });
    if (sinMigracion(err)) return responder(409, { error: FALTA, falta: "migracion-crm.sql" });
    if (/23505|clientes_email_key/.test(String(err && err.message))) {
      return responder(409, { error: "Ese email ya pertenece a otro cliente" });
    }
    console.error("admin-clientes:", err && err.message);
    return responder(502, { error: "No se pudo gestionar el CRM" });
  }
};

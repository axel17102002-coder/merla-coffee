// Lógica pura del CRM de Merla Coffee.
// Cruza `clientes`, `pedidos` y `presupuestos` para armar un directorio único
// de minoristas (B2C) y mayoristas/cafeterías (B2B) con métricas y segmentos.

const { CONFIG } = require("../../public/motor.js");

const TIPOS_CLIENTE = [
  { clave: "minorista", etiqueta: "Minorista" },
  { clave: "mayorista", etiqueta: "Mayorista" },
  { clave: "cafeteria", etiqueta: "Cafetería" },
  { clave: "evento", etiqueta: "Evento / Empresa" },
];

const ETAPAS_CRM = [
  { clave: "prospecto", etiqueta: "Prospecto" },
  { clave: "contactado", etiqueta: "Contactado" },
  { clave: "muestra", etiqueta: "Muestra enviada" },
  { clave: "presupuestado", etiqueta: "Presupuestado" },
  { clave: "cliente", etiqueta: "Cliente" },
  { clave: "inactivo", etiqueta: "Inactivo" },
];

const TIPOS_INTERACCION = [
  { clave: "nota", etiqueta: "Nota" },
  { clave: "whatsapp", etiqueta: "WhatsApp" },
  { clave: "llamada", etiqueta: "Llamada" },
  { clave: "mail", etiqueta: "Mail" },
  { clave: "muestra", etiqueta: "Muestra" },
];

const DIAS_RECOMPRA_MIN = 25;
const DIAS_RECOMPRA_MAX = 75;
const DIAS_PRESU_SEGUIMIENTO = 3;
const VIP_PEDIDOS = 3;
const VIP_GASTADO = 60000;
const MS_DIA = 86400000;

function normalizarEmail(v) {
  return String(v == null ? "" : v).trim().toLowerCase();
}

// Normaliza teléfonos argentinos para cruzar formatos (+54 9 221..., 0221 15..., 221...)
function normalizarTel(v) {
  let d = String(v == null ? "" : v).replace(/\D/g, "");
  if (d.length < 6) return "";
  if (d.startsWith("549") && d.length >= 12) d = d.slice(3);
  else if (d.startsWith("54") && d.length >= 11) d = d.slice(2);
  d = d.replace(/^0+/, "");
  if (d.length > 10) d = d.replace(/^(\d{2,4})15(\d{6,8})$/, "$1$2");
  return d.length >= 6 ? d : "";
}

function normalizarEtiquetas(v) {
  const crudo = Array.isArray(v) ? v : String(v == null ? "" : v).split(",");
  const vistas = new Set();
  const salida = [];
  for (const item of crudo) {
    const t = String(item == null ? "" : item).trim().replace(/^#+/, "").toLowerCase().slice(0, 30);
    if (!t || vistas.has(t)) continue;
    vistas.add(t);
    salida.push(t);
    if (salida.length >= 15) break;
  }
  return salida;
}

// Fecha actual en Argentina (UTC-3) como "AAAA-MM-DD"
function fechaHoyAR(ahora = new Date()) {
  return new Date(ahora.getTime() - 3 * 3600000).toISOString().slice(0, 10);
}

function textoLimpio(v) {
  const t = String(v == null ? "" : v).trim();
  return t || "";
}

function nombreCafeBase(nombre) {
  return String(nombre || "").replace(/\s*·\s*(Pack x\d+|Individual|Bolsa.*|Caja.*)$/i, "").trim() || String(nombre || "").trim();
}

function construirDirectorio({
  clientes = [],
  pedidos = [],
  presupuestos = [],
  interaccionesPorCliente = {},
  ahora = new Date(),
} = {}) {
  const hoyAR = fechaHoyAR(ahora);
  const ahoraMs = ahora.getTime();
  const puntosCanje = (CONFIG && CONFIG.fidelidad && CONFIG.fidelidad.canjePuntos) || 350;

  const entradas = [];
  const porEmail = new Map();
  const porTel = new Map();
  const porNombreSinContacto = new Map();

  const indexar = (e) => {
    const em = normalizarEmail(e.email);
    const tel = normalizarTel(e.telefono);
    if (em && !porEmail.has(em)) porEmail.set(em, e);
    if (tel && !porTel.has(tel)) porTel.set(tel, e);
    if (!em && !tel) {
      const nom = textoLimpio(e.nombre || e.empresa).toLowerCase();
      if (nom && !porNombreSinContacto.has(nom)) porNombreSinContacto.set(nom, e);
    }
  };

  const buscar = (email, telefono, nombre) => {
    const em = normalizarEmail(email);
    if (em && porEmail.has(em)) return porEmail.get(em);
    const tel = normalizarTel(telefono);
    if (tel && porTel.has(tel)) return porTel.get(tel);
    if (!em && !tel) {
      const nom = textoLimpio(nombre).toLowerCase();
      if (nom && porNombreSinContacto.has(nom)) return porNombreSinContacto.get(nom);
    }
    return null;
  };

  const crearEntrada = (base) => {
    const e = {
      clave: base.clave,
      id: base.id || null,
      nombre: textoLimpio(base.nombre),
      empresa: textoLimpio(base.empresa),
      email: normalizarEmail(base.email),
      telefono: textoLimpio(base.telefono),
      instagram: textoLimpio(base.instagram).replace(/^@/, ""),
      ciudad: textoLimpio(base.ciudad),
      provincia: textoLimpio(base.provincia),
      tipo: base.tipo || "minorista",
      etapa: base.etapa || "prospecto",
      etapaEnDb: Boolean(base.etapaEnDb),
      etiquetas: normalizarEtiquetas(base.etiquetas || []),
      notas: textoLimpio(base.notas),
      proximo_contacto: base.proximo_contacto ? String(base.proximo_contacto).slice(0, 10) : null,
      puntos: Math.max(0, Number(base.puntos) || 0),
      creado: base.creado || null,
      gastado: 0,
      cantidadPedidos: 0,
      ultimaCompra: null,
      cafes: {},
      presupuestosCount: 0,
      presupuestoPendiente: null,
      interaccionesCount: base.id ? Number(interaccionesPorCliente[base.id] || 0) : 0,
    };
    entradas.push(e);
    indexar(e);
    return e;
  };

  // 1) Base desde tabla `clientes`
  for (const c of clientes || []) {
    crearEntrada({
      clave: c.id,
      id: c.id,
      nombre: c.nombre,
      empresa: c.empresa,
      email: c.email,
      telefono: c.telefono,
      instagram: c.instagram,
      ciudad: c.ciudad,
      provincia: c.provincia,
      tipo: c.tipo || "minorista",
      etapa: c.etapa || "cliente",
      etapaEnDb: Boolean(c.etapa),
      etiquetas: c.etiquetas,
      notas: c.notas,
      proximo_contacto: c.proximo_contacto,
      puntos: c.puntos,
      creado: c.creado,
    });
  }

  // 2) Enriquecer y sumar compras desde `pedidos`
  for (const p of pedidos || []) {
    const envio = p.envio || {};
    const em = normalizarEmail(p.cliente_email);
    const tel = textoLimpio(envio.telefono);
    const nom = textoLimpio(envio.nombre);
    if (!em && !tel && !nom) continue;

    let e = buscar(em, tel, nom);
    if (!e) {
      const telNorm = normalizarTel(tel);
      const clave = em ? `em:${em}` : telNorm ? `tel:${telNorm}` : `nom:${nom.toLowerCase()}`;
      e = crearEntrada({
        clave,
        nombre: nom,
        email: em,
        telefono: tel,
        ciudad: envio.ciudad,
        provincia: envio.provincia,
        tipo: p.origen === "mayorista" ? "mayorista" : "minorista",
        etapa: p.estado === "aprobado" ? "cliente" : "prospecto",
        creado: p.creado,
      });
    } else {
      if (!e.nombre && nom) e.nombre = nom;
      if (!e.email && em) { e.email = em; porEmail.set(em, e); }
      if (!e.telefono && tel) {
        e.telefono = tel;
        const tn = normalizarTel(tel);
        if (tn && !porTel.has(tn)) porTel.set(tn, e);
      }
      if (!e.ciudad && envio.ciudad) e.ciudad = textoLimpio(envio.ciudad);
      if (!e.provincia && envio.provincia) e.provincia = textoLimpio(envio.provincia);
      if (!e.id && e.tipo === "minorista" && p.origen === "mayorista") e.tipo = "mayorista";
    }

    if (p.estado === "aprobado") {
      e.cantidadPedidos += 1;
      e.gastado += Number(p.total) || 0;
      if (p.creado && (!e.ultimaCompra || new Date(p.creado) > new Date(e.ultimaCompra))) {
        e.ultimaCompra = p.creado;
      }
      if (!e.etapaEnDb) e.etapa = "cliente";
      for (const item of p.items || []) {
        const cafe = nombreCafeBase(item.nombre);
        if (!cafe) continue;
        const cant = Number(item.unidades) || Number(item.qty) || 1;
        e.cafes[cafe] = (e.cafes[cafe] || 0) + cant;
      }
    }
  }

  // 3) Cruzar `presupuestos` (mayoristas, cafeterías y armados a medida)
  for (const pr of presupuestos || []) {
    const em = normalizarEmail(pr.cliente_email);
    const tel = textoLimpio(pr.cliente_telefono);
    const nom = textoLimpio(pr.cliente_nombre);
    if (!em && !tel && !nom) continue;

    let e = buscar(em, tel, nom);
    if (!e) {
      const telNorm = normalizarTel(tel);
      const clave = em ? `em:${em}` : telNorm ? `tel:${telNorm}` : `nom:${nom.toLowerCase()}`;
      e = crearEntrada({
        clave,
        nombre: nom,
        email: em,
        telefono: tel,
        tipo: "mayorista",
        etapa: pr.estado === "aceptado" ? "cliente" : "presupuestado",
        creado: pr.creado,
      });
    } else {
      if (!e.nombre && nom) e.nombre = nom;
      if (!e.email && em) { e.email = em; porEmail.set(em, e); }
      if (!e.telefono && tel) {
        e.telefono = tel;
        const tn = normalizarTel(tel);
        if (tn && !porTel.has(tn)) porTel.set(tn, e);
      }
    }

    e.presupuestosCount += 1;

    if (pr.estado === "enviado" && pr.creado) {
      const dias = Math.floor((ahoraMs - new Date(pr.creado).getTime()) / MS_DIA);
      if (dias >= DIAS_PRESU_SEGUIMIENTO) {
        if (!e.presupuestoPendiente || dias < e.presupuestoPendiente.dias) {
          e.presupuestoPendiente = {
            id: pr.id,
            numero: pr.numero,
            dias,
            token: pr.token,
            total: Number(pr.total) || 0,
          };
        }
      }
    }
  }

  // 4) Calcular métricas, favoritos y segmentos
  const resumen = { total: 0, seguimiento: 0, recompra: 0, b2b: 0, puntos: 0, vip: 0 };

  const lista = entradas.map((e) => {
    const ticketPromedio = e.cantidadPedidos ? Math.round(e.gastado / e.cantidadPedidos) : 0;
    const diasSinComprar = e.ultimaCompra
      ? Math.max(0, Math.floor((ahoraMs - new Date(e.ultimaCompra).getTime()) / MS_DIA))
      : null;

    const favoritos = Object.entries(e.cafes)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([nombre, unidades]) => ({ nombre, unidades }));

    const vencidoContacto = Boolean(e.proximo_contacto && e.proximo_contacto <= hoyAR);
    const segmentos = {
      seguimiento: vencidoContacto || Boolean(e.presupuestoPendiente),
      recompra: diasSinComprar !== null && diasSinComprar >= DIAS_RECOMPRA_MIN && diasSinComprar <= DIAS_RECOMPRA_MAX && e.etapa !== "inactivo",
      b2b: e.tipo !== "minorista" || e.presupuestosCount > 0,
      puntos: e.puntos >= puntosCanje,
      vip: e.cantidadPedidos >= VIP_PEDIDOS || e.gastado >= VIP_GASTADO,
    };

    resumen.total += 1;
    if (segmentos.seguimiento) resumen.seguimiento += 1;
    if (segmentos.recompra) resumen.recompra += 1;
    if (segmentos.b2b) resumen.b2b += 1;
    if (segmentos.puntos) resumen.puntos += 1;
    if (segmentos.vip) resumen.vip += 1;

    return {
      clave: e.clave,
      id: e.id,
      nombre: e.nombre || e.empresa || e.email || e.telefono || "Sin nombre",
      empresa: e.empresa,
      email: e.email,
      telefono: e.telefono,
      instagram: e.instagram,
      ciudad: e.ciudad,
      provincia: e.provincia,
      tipo: e.tipo,
      etapa: e.etapa,
      etiquetas: e.etiquetas,
      notas: e.notas,
      proximo_contacto: e.proximo_contacto,
      puntos: e.puntos,
      gastado: Math.round(e.gastado),
      cantidadPedidos: e.cantidadPedidos,
      ticketPromedio,
      ultimaCompra: e.ultimaCompra,
      diasSinComprar,
      favoritos,
      presupuestosCount: e.presupuestosCount,
      presupuestoPendiente: e.presupuestoPendiente,
      interaccionesCount: e.interaccionesCount,
      creado: e.creado,
      segmentos,
    };
  });

  // Orden: primero los que requieren seguimiento, luego mayor LTV, luego más recientes
  lista.sort((a, b) => {
    if (a.segmentos.seguimiento !== b.segmentos.seguimiento) return a.segmentos.seguimiento ? -1 : 1;
    if (a.segmentos.seguimiento && b.segmentos.seguimiento) {
      const fa = a.proximo_contacto || "9999-12-31";
      const fb = b.proximo_contacto || "9999-12-31";
      if (fa !== fb) return fa < fb ? -1 : 1;
    }
    if (a.gastado !== b.gastado) return b.gastado - a.gastado;
    const da = a.ultimaCompra || a.creado || "";
    const db = b.ultimaCompra || b.creado || "";
    return db.localeCompare(da);
  });

  return { clientes: lista, resumen };
}

module.exports = {
  TIPOS_CLIENTE,
  ETAPAS_CRM,
  TIPOS_INTERACCION,
  normalizarEmail,
  normalizarTel,
  normalizarEtiquetas,
  fechaHoyAR,
  construirDirectorio,
};

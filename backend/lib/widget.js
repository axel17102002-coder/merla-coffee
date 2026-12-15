// Resumen del negocio para el widget del iPhone (/api/widget-resumen).
// Es público (un widget no puede guardar la clave de admin), así que lleva
// SOLO cantidades, montos y nombres de productos: ningún dato de clientes
// (ni nombre, ni email, ni teléfono, ni dirección). Misma división en etapas
// que `etapaDe` de admin.js.

const ORIGENES_COBRO_A_MANO = ["whatsapp", "mayorista", "directa"];
const STOCK_BAJO = 5; // el mismo umbral que el panel
const HUSO_MS = -3 * 3600 * 1000; // Argentina, sin horario de verano

const diaAR = (ms) => new Date(ms + HUSO_MS).toISOString().slice(0, 10);

function etapa(p) {
  if (p.estado === "pendiente") return ORIGENES_COBRO_A_MANO.includes(p.origen) ? "por_cobrar" : "carrito";
  if (p.estado !== "aprobado") return "cerrado";
  const e = p.estado_entrega || "pendiente";
  if (e === "entregado") return "entregado";
  if (e === "despachado" || e === "listo_retiro") return "en_camino";
  return "por_preparar";
}

// Un pack x5 son 5 bolsas (igual que unidadesDeItem del panel).
function unidades(items) {
  return (Array.isArray(items) ? items : []).reduce((s, it) => {
    if (Number(it.unidades) > 0) return s + Number(it.unidades);
    const qty = Number(it.qty) || 0;
    const m = String(it.nombre || "").match(/\s[-·]\s[^-·]*x\s*(\d+)[^-·]*$/i);
    return s + (m ? qty * Number(m[1]) : qty);
  }, 0);
}

function entrega(p) {
  const e = p.envio || {};
  if (e.metodo !== "envio") return "Retiro";
  if (e.proveedor === "local" || String(e.opcionGrupo || "").startsWith("local:")) return "La Plata";
  return "Envío";
}

// abiertos: pedidos pendientes o aprobados sin entregar (cualquier fecha).
// recientes: aprobados de los últimos días, para las ventas.
function resumenWidget({ abiertos = [], recientes = [], productos = [], ahora = Date.now() }) {
  const cuenta = { por_cobrar: 0, por_preparar: 0, en_camino: 0 };
  const preparar = [];
  for (const p of abiertos) {
    const et = etapa(p);
    if (et in cuenta) cuenta[et]++;
    if (et === "por_preparar") preparar.push(p);
  }
  preparar.sort((a, b) => new Date(a.creado) - new Date(b.creado));

  const hoy = diaAR(ahora);
  const dias = [];
  for (let i = 6; i >= 0; i--) dias.push({ dia: diaAR(ahora - i * 86400000), monto: 0, ventas: 0 });
  const porDia = Object.fromEntries(dias.map((d) => [d.dia, d]));
  for (const p of recientes) {
    if (p.estado !== "aprobado") continue;
    const d = porDia[diaAR(new Date(p.creado).getTime())];
    if (!d) continue;
    d.monto += Math.round(Number(p.total) || 0);
    d.ventas++;
  }
  const suma = (lista) => lista.reduce((s, d) => ({ monto: s.monto + d.monto, ventas: s.ventas + d.ventas }), { monto: 0, ventas: 0 });

  const stockBajo = productos
    .filter((p) => p.activo && !p.descontinuado && Number(p.stock) <= STOCK_BAJO)
    .sort((a, b) => Number(a.stock) - Number(b.stock))
    .slice(0, 12)
    .map((p) => ({ nombre: String(p.nombre || "").slice(0, 40), stock: Math.max(0, Number(p.stock) || 0) }));

  return {
    actualizado: new Date(ahora).toISOString(),
    porCobrar: cuenta.por_cobrar,
    porPreparar: cuenta.por_preparar,
    enCamino: cuenta.en_camino,
    preparar: preparar.slice(0, 20).map((p) => ({
      numero: Number(p.numero) || null,
      unidades: unidades(p.items),
      entrega: entrega(p),
      desde: p.creado,
    })),
    hoy: porDia[hoy] ? { monto: porDia[hoy].monto, ventas: porDia[hoy].ventas } : { monto: 0, ventas: 0 },
    semana: suma(dias),
    dias: dias.map((d) => ({ dia: d.dia, monto: d.monto })),
    stockBajo,
  };
}

module.exports = { resumenWidget, etapa, unidades, diaAR };

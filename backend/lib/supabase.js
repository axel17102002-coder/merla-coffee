// Cliente mínimo de Supabase (REST/PostgREST) para las funciones de Netlify.
// Usa la SERVICE ROLE key: solo puede vivir en variables de entorno del
// servidor, nunca en el código del navegador.

// Supabase actualmente recomienda las secret keys (`sb_secret_...`).
// Conservamos el nombre legacy como alternativa para proyectos que todavía
// usan una service_role JWT.
// Las credenciales se leen en CADA llamada (no al cargar el módulo): en
// Cloudflare Workers las variables de entorno recién existen con el request.
async function sb(path, { method = "GET", body, headers = {} } = {}) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error(
      "Faltan SUPABASE_URL y SUPABASE_SECRET_KEY (o la legacy SUPABASE_SERVICE_ROLE_KEY; ver README)"
    );
  }
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${method} ${path}: HTTP ${res.status} ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

// Llamada a una función SQL (RPC)
function sbRpc(nombre, args) {
  return sb(`rpc/${nombre}`, { method: "POST", body: args });
}

// Las notas de sabor se cargan en el panel separadas por ";". Si no hay ningún
// ";", se separan por comas ("Caramelo, chocolate, lima" eran una sola nota en
// la tienda). Cada una arranca con mayúscula, como el resto.
function separarNotas(texto) {
  const limpio = String(texto || "").trim();
  if (!limpio) return [];
  return limpio
    .split(limpio.includes(";") ? ";" : ",")
    .map((n) => n.trim())
    .filter((n) => /[\p{L}\p{N}]/u.test(n)) // sin restos sueltos como ","
    .map((n) => n.charAt(0).toUpperCase() + n.slice(1));
}

// Trae el catálogo completo: productos activos con sus presentaciones activas.
// Se consultan por separado para que también funcione mientras la relación
// producto_id → productos.id todavía no fue creada en Supabase tras importar
// las tablas desde CSV.
async function obtenerCatalogo() {
  const [productos, presentaciones] = await Promise.all([
    sb("productos?select=*&activo=is.true&order=nombre.asc"),
    sb("presentaciones?select=*&activo=is.true"),
  ]);
  return productos.map((p) => ({
    ...p,
    notas: separarNotas(p.notas),
    presentaciones: presentaciones.filter((x) => x.producto_id === p.id),
  }));
}

// Busca un cupón activo por código (solo letras, números, guiones)
async function obtenerCupon(codigo) {
  const limpio = String(codigo || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,40}$/.test(limpio)) return null;
  const rows = await sb(`cupones?codigo=eq.${encodeURIComponent(limpio)}&activo=is.true`);
  return rows[0] || null;
}

// Puntos de un cliente por email (0 si no existe)
async function obtenerPuntos(email) {
  const limpio = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio)) return null;
  const rows = await sb(`clientes?select=puntos&email=eq.${encodeURIComponent(limpio)}`);
  return rows[0] ? rows[0].puntos : 0;
}

// ¿Este email ya usó este cupón? (los cupones son de un solo uso por persona)
// Si la tabla cupones_usados todavía no existe (migración pendiente) o la
// consulta falla, NO bloqueamos la venta: devolvemos false. La restricción de
// un-solo-uso se activa sola cuando la tabla está creada.
async function cuponYaUsado(codigo, email) {
  const cod = String(codigo || "").trim().toUpperCase();
  const mail = String(email || "").trim().toLowerCase();
  if (!cod || !mail) return false;
  try {
    const rows = await sb(
      `cupones_usados?select=id&codigo=eq.${encodeURIComponent(cod)}&email=eq.${encodeURIComponent(mail)}&limit=1`
    );
    return rows.length > 0;
  } catch (err) {
    console.warn("cuponYaUsado (se permite el cupón):", err.message);
    return false;
  }
}

module.exports = { sb, sbRpc, obtenerCatalogo, separarNotas, obtenerCupon, obtenerPuntos, cuponYaUsado };

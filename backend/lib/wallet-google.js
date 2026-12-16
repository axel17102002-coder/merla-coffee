// Tarjeta Club Merla en Google Wallet.
//
// Cómo funciona:
// - El cliente verifica su email (mismo código que para canjear puntos) y
//   pide la tarjeta: `linkGuardar` arma un JWT firmado con la cuenta de servicio
//   que trae la clase (el diseño del programa) y el objeto (su tarjeta, con sus
//   puntos). El link https://pay.google.com/gp/v/save/<jwt> la agrega a Wallet.
// - Cada vez que le cambian los puntos (cobro, cancelación, ajuste…),
//   `sincronizarPuntosWallet` le pide a la API de Google que actualice el saldo.
//   Si el cliente nunca agregó la tarjeta, Google responde 404 y no pasa nada.
//
// Secretos (Cloudflare → Settings → Variables and Secrets):
//   GOOGLE_WALLET_ISSUER_ID   el número de emisor de Google Pay & Wallet Console
//   GOOGLE_WALLET_SA_EMAIL    el email de la cuenta de servicio de Google Cloud
//   GOOGLE_WALLET_SA_KEY      su clave privada (el "private_key" del JSON, PEM)
// Sin los tres, todo esto está apagado y la tienda no muestra el botón.
//
// Nunca lanza hacia afuera en la sincronización: si Google falla, el cobro o
// el cambio del panel igual se guardan.

const crypto = require("node:crypto");
const { CONFIG } = require("../../public/motor.js");

const SITIO = "https://merlacoffee.com.ar";
const API = "https://walletobjects.googleapis.com/walletobjects/v1";
const VERDE = "#2f4a36";

function config() {
  const issuerId = String(process.env.GOOGLE_WALLET_ISSUER_ID || "").trim();
  let saEmail = String(process.env.GOOGLE_WALLET_SA_EMAIL || "").trim().replace(/^"|"$/g, "");
  let crudo = String(process.env.GOOGLE_WALLET_SA_KEY || "").trim();
  // Se acepta también el JSON entero de la cuenta de servicio: de ahí salen la
  // clave y el email (así no hay que copiar a mano solo una parte).
  if (crudo.startsWith("{")) {
    try {
      const json = JSON.parse(crudo);
      crudo = json.private_key || "";
      if (json.client_email) saEmail = json.client_email;
    } catch { /* no era JSON válido: se intenta como clave suelta */ }
  }
  // Pegada desde el JSON puede venir entre comillas y con "\n" escritos en vez de saltos
  const saKey = crudo.replace(/^"|",?$/g, "").replace(/\\n/g, "\n").trim();
  return { issuerId, saEmail, saKey };
}
const walletActivo = () => { const c = config(); return Boolean(c.issuerId && c.saEmail && c.saKey); };

const normalizar = (email) => String(email || "").trim().toLowerCase();

// El id de la tarjeta no lleva el email (Google lo ve en sus logs y URLs): es
// una firma del email con el secreto del servidor, siempre la misma para cada uno.
function idObjeto(email, issuerId = config().issuerId) {
  const s = process.env.CANJE_SECRET || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const h = crypto.createHmac("sha256", s).update(`merla-wallet-v1|${normalizar(email)}`).digest("hex").slice(0, 32);
  return `${issuerId}.socio_${h}`;
}
const idClase = (issuerId = config().issuerId) => `${issuerId}.club_merla`;

const fmt = (n) => "$" + Number(n).toLocaleString("es-AR");

function clase(issuerId) {
  const f = CONFIG.fidelidad;
  return {
    id: idClase(issuerId),
    issuerName: "Merla Coffee",
    programName: "Club Merla",
    programLogo: {
      sourceUri: { uri: `${SITIO}/img/icon-512.png` },
      contentDescription: { defaultValue: { language: "es-AR", value: "Logo de Merla Coffee" } },
    },
    hexBackgroundColor: VERDE,
    countryCode: "AR",
    reviewStatus: "UNDER_REVIEW",
    multipleDevicesAndHoldersAllowedStatus: "ONE_USER_ALL_DEVICES",
    textModulesData: [{
      id: "como",
      header: "Cómo funciona",
      body: `Sumás ${f.puntosPorCien} punto por cada $100 de cada compra confirmada. ` +
        `Con ${f.canjePuntos} puntos tenés ${fmt(f.canjeDescuento)} de descuento: se canjean desde el carrito de la tienda.`,
    }],
    linksModuleData: { uris: [{ id: "tienda", uri: SITIO, description: "Comprar en merlacoffee.com.ar" }] },
  };
}

// Lo que dice la tarjeta del cliente según sus puntos
function datosPuntos(puntos) {
  const f = CONFIG.fidelidad, p = Math.max(0, Math.floor(Number(puntos) || 0));
  return {
    loyaltyPoints: { label: "Puntos", balance: { int: p } },
    secondaryLoyaltyPoints: {
      label: "Para canjear",
      balance: { string: p >= f.canjePuntos ? `${fmt(f.canjeDescuento)} listos` : `Faltan ${f.canjePuntos - p}` },
    },
  };
}

function objeto(email, puntos, nombre, issuerId) {
  const limpio = normalizar(email);
  return {
    id: idObjeto(limpio, issuerId),
    classId: idClase(issuerId),
    state: "ACTIVE",
    accountId: limpio,
    accountName: String(nombre || "").trim().slice(0, 60) || limpio,
    ...datosPuntos(puntos),
    // El QR lleva el email: escaneándolo, el panel lo encuentra en el buscador
    barcode: { type: "QR_CODE", value: limpio },
  };
}

// ── JWT RS256 con WebCrypto (anda en Workers y en Node) ──
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
let claveImportada = null;
async function clavePrivada(pem) {
  if (claveImportada && claveImportada.pem === pem) return claveImportada.key;
  const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
  const key = await globalThis.crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  claveImportada = { pem, key };
  return key;
}
async function firmarJwt(payload, pem) {
  const cabeza = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const cuerpo = b64url(JSON.stringify(payload));
  const firma = await globalThis.crypto.subtle.sign("RSASSA-PKCS1-v1_5", await clavePrivada(pem), Buffer.from(`${cabeza}.${cuerpo}`));
  return `${cabeza}.${cuerpo}.${b64url(firma)}`;
}

// Link "Agregar a Google Wallet" para un cliente
async function linkGuardar({ email, puntos, nombre }, ahora = Date.now()) {
  const { issuerId, saEmail, saKey } = config();
  const jwt = await firmarJwt({
    iss: saEmail,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(ahora / 1000),
    origins: [SITIO],
    payload: { loyaltyClasses: [clase(issuerId)], loyaltyObjects: [objeto(email, puntos, nombre, issuerId)] },
  }, saKey);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

// ── API de Google (para actualizar el saldo) ──
let token = { valor: null, vence: 0 };
async function tokenAcceso() {
  if (token.valor && token.vence > Date.now() + 60000) return token.valor;
  const { saEmail, saKey } = config();
  const ahora = Math.floor(Date.now() / 1000);
  const assertion = await firmarJwt({
    iss: saEmail,
    scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: "https://oauth2.googleapis.com/token",
    iat: ahora,
    exp: ahora + 3600,
  }, saKey);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${assertion}`,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`token de Google: ${r.status} ${d.error || ""}`);
  token = { valor: d.access_token, vence: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
  return token.valor;
}

// Pone en la tarjeta del cliente el saldo que tiene hoy en la base.
async function sincronizarPuntosWallet(email) {
  const limpio = normalizar(email);
  if (!walletActivo() || !limpio) return false;
  try {
    const { sb } = require("./supabase.js");
    const [cliente] = await sb(`clientes?email=eq.${encodeURIComponent(limpio)}&select=puntos&limit=1`);
    const r = await fetch(`${API}/loyaltyObject/${encodeURIComponent(idObjeto(limpio))}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${await tokenAcceso()}`, "Content-Type": "application/json" },
      body: JSON.stringify(datosPuntos(cliente ? cliente.puntos : 0)),
    });
    if (r.status === 404) return false; // nunca agregó la tarjeta
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return true;
  } catch (err) {
    console.warn("wallet-google: no se pudo actualizar la tarjeta:", err.message);
    return false;
  }
}

// Lo mismo, a partir de un pedido (filtro de PostgREST, p. ej. "id=eq.<uuid>").
async function sincronizarWalletDePedido(filtro) {
  if (!walletActivo()) return false;
  try {
    const { sb } = require("./supabase.js");
    const [pedido] = await sb(`pedidos?${filtro}&select=cliente_email&limit=1`);
    return pedido && pedido.cliente_email ? await sincronizarPuntosWallet(pedido.cliente_email) : false;
  } catch (err) {
    console.warn("wallet-google: no encontré el pedido para actualizar la tarjeta:", err.message);
    return false;
  }
}

// Diagnóstico sin datos de nadie: ¿la clave se puede leer? ¿Google la acepta?
// Devuelve solo "ok" o el motivo (nunca la clave ni el token).
async function probarWallet() {
  const { issuerId, saEmail, saKey } = config();
  const r = { issuer: /^\d{10,25}$/.test(issuerId) ? "ok" : "el Issuer ID no parece un número",
    cuenta: /@.+\.iam\.gserviceaccount\.com$/.test(saEmail) ? "ok" : "el email no parece de una cuenta de servicio",
    clave: "ok", google: "sin probar" };
  if (!/-----BEGIN PRIVATE KEY-----/.test(saKey)) r.clave = "no empieza con -----BEGIN PRIVATE KEY-----";
  try { await clavePrivada(saKey); } catch (err) { r.clave = `no se pudo leer: ${err.message}`; return r; }
  try { token = { valor: null, vence: 0 }; await tokenAcceso(); r.google = "ok"; } catch (err) { r.google = err.message; }
  return r;
}

module.exports = { walletActivo, probarWallet, linkGuardar, sincronizarPuntosWallet, sincronizarWalletDePedido, datosPuntos, idObjeto, objeto, clase, firmarJwt };

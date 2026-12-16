// Tarjeta Club Merla en Google Wallet (ver backend/lib/wallet-google.js).
//   GET  /api/wallet                      → { google }  (¿está configurada?)
//   POST /api/wallet { email, canjePase } → { url }     (link para agregarla)
// Pide el mismo pase que el canje de puntos: la tarjeta muestra el saldo y el
// email, así que solo la saca quien demostró que la casilla es suya.

const { paseValido } = require("../lib/canje.js");
const { sb } = require("../lib/supabase.js");
const { walletActivo, linkGuardar, probarWallet } = require("../lib/wallet-google.js");
const { permitir, claveDe } = require("../lib/limite.js");

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const responder = (statusCode, cuerpo) => ({ statusCode, headers, body: JSON.stringify(cuerpo) });

exports.handler = async (event) => {
  if (event.httpMethod === "GET") {
    // ?probar=1 → diagnóstico de la configuración (sin datos de clientes)
    if ((event.queryStringParameters || {}).probar && walletActivo()) {
      if (!permitir(claveDe("wallet-probar", event), { max: 5, ventanaMs: 60000 }).ok) return responder(429, { error: "Esperá un minuto" });
      return responder(200, { google: true, diagnostico: await probarWallet() });
    }
    return responder(200, { google: walletActivo() });
  }
  if (event.httpMethod !== "POST") return responder(405, { error: "Método no permitido" });
  if (!walletActivo()) return responder(503, { error: "La tarjeta de Wallet todavía no está disponible" });

  const tope = permitir(claveDe("wallet", event), { max: 10, ventanaMs: 60000 });
  if (!tope.ok) return responder(429, { error: "Demasiados intentos. Probá de nuevo en un minuto." });

  try {
    const { email: crudo, canjePase } = JSON.parse(event.body || "{}");
    const email = String(crudo || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return responder(400, { error: "Ingresá un email válido" });
    if (!paseValido(canjePase, email)) {
      return responder(403, { error: "Confirmá tu email con el código que te mandamos por mail.", codigo: "canje_sin_verificar" });
    }
    const [cliente] = await sb(`clientes?email=eq.${encodeURIComponent(email)}&select=puntos,nombre&limit=1`);
    const url = await linkGuardar({ email, puntos: cliente ? cliente.puntos : 0, nombre: cliente && cliente.nombre });
    return responder(200, { url });
  } catch (err) {
    console.error("wallet:", err.message);
    return responder(502, { error: "No pudimos armar tu tarjeta. Probá de nuevo en un rato." });
  }
};

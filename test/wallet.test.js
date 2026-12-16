// Tests de la tarjeta Club Merla en Google Wallet: el link firmado trae la
// tarjeta correcta, el id no expone el email, y sin pase no se arma. No tocan la red.
//
//   node --test

const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

process.env.SUPABASE_URL = "https://base.test";
process.env.SUPABASE_SECRET_KEY = "clave-de-prueba";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const conClaves = () => {
  process.env.GOOGLE_WALLET_ISSUER_ID = "3388000000012345678";
  process.env.GOOGLE_WALLET_SA_EMAIL = "wallet@merla.iam.gserviceaccount.com";
  // Como se pega del JSON de Google: con "\n" escritos
  process.env.GOOGLE_WALLET_SA_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).replace(/\n/g, "\\n");
};
const sinClaves = () => {
  delete process.env.GOOGLE_WALLET_ISSUER_ID;
  delete process.env.GOOGLE_WALLET_SA_EMAIL;
  delete process.env.GOOGLE_WALLET_SA_KEY;
};

const wallet = require("../backend/lib/wallet-google.js");
const handler = require("../backend/functions/wallet.js").handler;
const { crearPase } = require("../backend/lib/canje.js");

const decodificar = (parte) => JSON.parse(Buffer.from(parte, "base64url").toString());

test("el link de Google Wallet va firmado con la cuenta de servicio y trae la tarjeta del cliente", async () => {
  conClaves();
  const url = await wallet.linkGuardar({ email: " Ana@Ejemplo.com ", puntos: 120, nombre: "Ana" });
  assert.match(url, /^https:\/\/pay\.google\.com\/gp\/v\/save\//);
  const jwt = url.split("/save/")[1];
  const [cabeza, cuerpo, firma] = jwt.split(".");
  assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${cabeza}.${cuerpo}`), publicKey, Buffer.from(firma, "base64url")), "firma RS256 válida");
  const p = decodificar(cuerpo);
  assert.equal(p.iss, "wallet@merla.iam.gserviceaccount.com");
  assert.equal(p.aud, "google");
  assert.equal(p.typ, "savetowallet");
  const [clase] = p.payload.loyaltyClasses, [obj] = p.payload.loyaltyObjects;
  assert.equal(clase.programName, "Club Merla");
  assert.equal(obj.classId, clase.id);
  assert.equal(obj.accountId, "ana@ejemplo.com");
  assert.equal(obj.accountName, "Ana");
  assert.equal(obj.loyaltyPoints.balance.int, 120);
  assert.equal(obj.secondaryLoyaltyPoints.balance.string, "Faltan 230");
  assert.equal(obj.barcode.value, "ana@ejemplo.com");
  assert.ok(obj.id.startsWith("3388000000012345678."));
  assert.ok(!obj.id.includes("ana"), "el id no lleva el email");
  assert.equal(obj.id, wallet.idObjeto("ANA@ejemplo.com"), "siempre el mismo id para el mismo email");
});

test("con puntos para canjear, la tarjeta lo dice", () => {
  assert.equal(wallet.datosPuntos(350).secondaryLoyaltyPoints.balance.string, "$1.500 listos");
  assert.equal(wallet.datosPuntos(0).secondaryLoyaltyPoints.balance.string, "Faltan 350");
});

test("sin las claves de Google está apagado y no sincroniza nada", async () => {
  sinClaves();
  assert.equal(wallet.walletActivo(), false);
  assert.equal(await wallet.sincronizarPuntosWallet("ana@ejemplo.com"), false);
  const r = await handler({ httpMethod: "GET", headers: {} });
  assert.deepEqual(JSON.parse(r.body), { google: false });
});

test("sin el pase del código por mail no se arma la tarjeta", async () => {
  conClaves();
  const sinPase = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ email: "ana@ejemplo.com" }) });
  assert.equal(sinPase.statusCode, 403);
  const paseAjeno = await handler({ httpMethod: "POST", headers: {}, body: JSON.stringify({ email: "ana@ejemplo.com", canjePase: crearPase("otro@ejemplo.com") }) });
  assert.equal(paseAjeno.statusCode, 403);
  sinClaves();
});

test("el código para la tarjeta no pide 350 puntos, pero sí que el email haya comprado", async () => {
  const canjeCodigo = require("../backend/functions/canje-codigo.js").handler;
  const original = globalThis.fetch;
  let pedido = "";
  globalThis.fetch = async (url) => { pedido = String(url); return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } }); };
  try {
    const r = await canjeCodigo({ httpMethod: "POST", headers: { "x-forwarded-for": "10.0.0.9" }, body: JSON.stringify({ email: "nadie@ejemplo.com", para: "wallet" }) });
    assert.equal(r.statusCode, 400);
    assert.match(JSON.parse(r.body).error, /primera compra/);
    assert.match(pedido, /clientes\?email=eq\.nadie%40ejemplo\.com/);
  } finally {
    globalThis.fetch = original;
  }
});

test("acepta el JSON entero de la cuenta de servicio en GOOGLE_WALLET_SA_KEY", async () => {
  sinClaves();
  process.env.GOOGLE_WALLET_ISSUER_ID = "3388000000012345678";
  process.env.GOOGLE_WALLET_SA_EMAIL = "otra-cosa";
  process.env.GOOGLE_WALLET_SA_KEY = JSON.stringify({ type: "service_account", client_email: "x@p.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
  const url = await wallet.linkGuardar({ email: "ana@ejemplo.com", puntos: 1 });
  const p = JSON.parse(Buffer.from(url.split("/save/")[1].split(".")[1], "base64url").toString());
  assert.equal(p.iss, "x@p.iam.gserviceaccount.com");
  sinClaves();
});

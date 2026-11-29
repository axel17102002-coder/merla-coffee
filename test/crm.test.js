// Tests del CRM (directorio unificado, segmentos y API de administración).
//
//   node --test
//
// Convención: cada test dice QUÉ regla protege, no cómo está escrita.

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.SUPABASE_URL = "https://base.test";
process.env.SUPABASE_SECRET_KEY = "clave-de-prueba";
process.env.ADMIN_TOKEN = "token-admin-de-prueba";

const {
  normalizarTel,
  normalizarEtiquetas,
  fechaHoyAR,
  construirDirectorio,
} = require("../backend/lib/crm.js");
const adminClientes = require("../backend/functions/admin-clientes.js").handler;

function simularRed(reglas) {
  const llamadas = [];
  globalThis.fetch = async (url, opciones = {}) => {
    const llamada = {
      metodo: opciones.method || "GET",
      url: String(url),
      body: opciones.body ? JSON.parse(opciones.body) : undefined,
    };
    llamadas.push(llamada);
    for (const [patron, respuesta] of reglas) {
      if (!patron.test(`${llamada.metodo} ${llamada.url}`)) continue;
      const { status = 200, json = null } = (typeof respuesta === "function" ? respuesta(llamada) : respuesta) || {};
      return {
        ok: status < 400,
        status,
        json: async () => json,
        text: async () => (json === null ? "" : JSON.stringify(json)),
      };
    }
    throw new Error(`llamada no prevista: ${llamada.metodo} ${llamada.url}`);
  };
  return llamadas;
}

const admin = (metodo, cuerpo, query = {}) => adminClientes({
  httpMethod: metodo,
  headers: { "x-admin-token": "token-admin-de-prueba" },
  queryStringParameters: query,
  body: cuerpo ? JSON.stringify(cuerpo) : "",
});

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const AHORA = new Date("2026-11-28T15:00:00Z"); // 12:00 en Argentina → 2026-11-28

// ===== Normalización =====

test("normalizarTel unifica formatos argentinos (+54 9, 0 y 15) y descarta basura", () => {
  assert.equal(normalizarTel("+54 9 221 555-1234"), "2215551234");
  assert.equal(normalizarTel("0221 15 555-1234"), "2215551234");
  assert.equal(normalizarTel("221 555 1234"), "2215551234");
  assert.equal(normalizarTel("54 11 4567-8901"), "1145678901");
  assert.equal(normalizarTel("123"), "");
});

test("normalizarEtiquetas limpia #, espacios, mayúsculas y duplicados", () => {
  assert.deepEqual(
    normalizarEtiquetas("#La Plata, cafetería, LA PLATA,  , #vip"),
    ["la plata", "cafetería", "vip"],
  );
});

test("fechaHoyAR usa la fecha de Argentina (UTC-3), no UTC", () => {
  // 2026-11-29 01:30 UTC son las 22:30 del 2026-11-28 en Argentina
  assert.equal(fechaHoyAR(new Date("2026-11-29T01:30:00Z")), "2026-11-28");
});

// ===== Directorio y segmentos =====

test("unifica clientes, pedidos y presupuestos por email o teléfono, calcula LTV y favoritos", () => {
  const { clientes, resumen } = construirDirectorio({
    ahora: AHORA,
    clientes: [
      {
        id: UUID_1,
        email: "Sofi@Mail.com",
        nombre: "Sofía Pérez",
        telefono: "221 555-1234",
        puntos: 420,
        tipo: "minorista",
        etapa: "cliente",
      },
    ],
    pedidos: [
      // Aprobado hace 40 días (entra en recompra 25-75d)
      {
        id: "ped-1",
        origen: "mercadopago",
        estado: "aprobado",
        cliente_email: "sofi@mail.com",
        total: 35000,
        creado: "2026-10-19T12:00:00Z",
        envio: { nombre: "Sofía", ciudad: "La Plata" },
        items: [
          { nombre: "Andino · Pack x5", qty: 2, unidades: 10 },
          { nombre: "Brasil Sertão · Individual", qty: 3, unidades: 3 },
        ],
      },
      // Segundo aprobado hace 50 días (juntos suman $65.000 → VIP)
      {
        id: "ped-2",
        origen: "whatsapp",
        estado: "aprobado",
        cliente_email: "sofi@mail.com",
        total: 30000,
        creado: "2026-10-09T12:00:00Z",
        envio: { nombre: "Sofía" },
        items: [{ nombre: "Andino · Pack x5", qty: 1, unidades: 5 }],
      },
      // Pedido pendiente: NO debe sumar al gastado ni a cantidadPedidos
      {
        id: "ped-pend",
        origen: "mercadopago",
        estado: "pendiente",
        cliente_email: "sofi@mail.com",
        total: 99999,
        creado: "2026-11-27T12:00:00Z",
        envio: { nombre: "Sofía" },
        items: [{ nombre: "Colombia", qty: 10, unidades: 10 }],
      },
    ],
    presupuestos: [
      // Sin email pero mismo teléfono en otro formato → se cruza con Sofía
      {
        id: "pr-1",
        numero: 7,
        token: "tok123",
        cliente_nombre: "Sofía",
        cliente_telefono: "+54 9 221 555-1234",
        total: 120000,
        estado: "enviado",
        creado: "2026-11-23T12:00:00Z", // 5 días sin respuesta → seguimiento
      },
    ],
  });

  assert.equal(clientes.length, 1);
  const sofi = clientes[0];
  assert.equal(sofi.clave, UUID_1);
  assert.equal(sofi.gastado, 65000);
  assert.equal(sofi.cantidadPedidos, 2);
  assert.equal(sofi.ticketPromedio, 32500);
  assert.equal(sofi.diasSinComprar, 40);
  assert.equal(sofi.ciudad, "La Plata");
  assert.equal(sofi.favoritos[0].nombre, "Andino");
  assert.equal(sofi.favoritos[0].unidades, 15);
  assert.equal(sofi.presupuestoPendiente.numero, 7);
  assert.equal(sofi.presupuestoPendiente.dias, 5);
  assert.deepEqual(sofi.segmentos, {
    seguimiento: true,
    recompra: true,
    b2b: true,
    puntos: true,
    vip: true,
  });
  assert.deepEqual(resumen, {
    total: 1,
    seguimiento: 1,
    recompra: 1,
    b2b: 1,
    puntos: 1,
    vip: 1,
  });
});

test("segmentos separan seguimiento vencido, recompra, B2B e inactivos, y ordenan urgentes arriba", () => {
  const { clientes } = construirDirectorio({
    ahora: AHORA,
    clientes: [
      // Lead B2B con seguimiento para HOY → primero
      { id: UUID_1, nombre: "Café Sur", tipo: "cafeteria", etapa: "muestra", proximo_contacto: "2026-11-28", puntos: 0 },
      // Cliente inactivo que compró hace 40 días → NO entra en recompra
      { id: UUID_2, email: "inactivo@mail.com", nombre: "Inactivo", tipo: "minorista", etapa: "inactivo", proximo_contacto: "2026-12-10", puntos: 100 },
    ],
    pedidos: [
      { id: "p-inact", estado: "aprobado", cliente_email: "inactivo@mail.com", total: 15000, creado: "2026-10-19T12:00:00Z", envio: {}, items: [] },
      // Cliente nuevo solo desde pedidos, 3 compras chicas → VIP por cantidad, no recompra (compró ayer)
      { id: "p-a", estado: "aprobado", cliente_email: "fiel@mail.com", total: 10000, creado: "2026-11-27T12:00:00Z", envio: { nombre: "Lucas" }, items: [] },
      { id: "p-b", estado: "aprobado", cliente_email: "fiel@mail.com", total: 10000, creado: "2026-11-10T12:00:00Z", envio: { nombre: "Lucas" }, items: [] },
      { id: "p-c", estado: "aprobado", cliente_email: "fiel@mail.com", total: 10000, creado: "2026-10-20T12:00:00Z", envio: { nombre: "Lucas" }, items: [] },
    ],
  });

  assert.equal(clientes[0].nombre, "Café Sur");
  assert.equal(clientes[0].segmentos.seguimiento, true);
  assert.equal(clientes[0].segmentos.b2b, true);

  // Segundo: Lucas por mayor LTV ($30.000 > $15.000)
  assert.equal(clientes[1].nombre, "Lucas");
  assert.equal(clientes[1].segmentos.vip, true);
  assert.equal(clientes[1].segmentos.recompra, false);

  const inact = clientes.find((c) => c.id === UUID_2);
  assert.equal(inact.segmentos.seguimiento, false);
  assert.equal(inact.segmentos.recompra, false);
});

// ===== API /api/admin-clientes =====

test("el CRM exige token de admin", async () => {
  const llamadas = simularRed([]);
  const r = await adminClientes({
    httpMethod: "GET",
    headers: { "x-admin-token": "cualquiera-invalido" },
    queryStringParameters: {},
  });
  assert.equal(r.statusCode, 401);
  assert.equal(llamadas.length, 0);
});

test("GET sin migracion-crm.sql degrada devolviendo el directorio armado desde pedidos", async () => {
  simularRed([
    [/GET .*clientes\?select=id,email,puntos,nombre/, { status: 400, json: { code: "PGRST204", message: "column clientes.nombre does not exist" } }],
    [/GET .*clientes\?select=id,email,puntos,creado/, { json: [{ id: UUID_1, email: "ana@mail.com", puntos: 500, creado: "2026-10-01T00:00:00Z" }] }],
    [/GET .*pedidos\?/, { json: [] }],
    [/GET .*presupuestos\?/, { json: [] }],
    [/GET .*cliente_interacciones\?/, { status: 404, json: { code: "PGRST205" } }],
  ]);

  const r = await admin("GET");
  assert.equal(r.statusCode, 200);
  const d = JSON.parse(r.body);
  assert.equal(d.tieneMigracion, false);
  assert.equal(d.clientes.length, 1);
  assert.equal(d.clientes[0].puntos, 500);
  assert.equal(d.clientes[0].segmentos.puntos, true);
});

test("POST crea un lead B2B y rechaza emails duplicados", async () => {
  let guardado = null;
  simularRed([
    [/GET .*clientes\?email=eq\.cafe%40sur\.com/, { json: [] }],
    [/POST .*clientes$/, (l) => { guardado = l.body; return { status: 201, json: [{ id: UUID_1, ...l.body }] }; }],
  ]);

  const ok = await admin("POST", {
    nombre: "Martín",
    empresa: "Café Sur",
    email: "Cafe@Sur.com",
    instagram: "@cafesur",
    tipo: "cafeteria",
    etapa: "muestra",
    etiquetas: "la plata, #especialidad",
    proximo_contacto: "2026-12-01",
  });
  assert.equal(ok.statusCode, 201);
  assert.equal(guardado.email, "cafe@sur.com");
  assert.equal(guardado.instagram, "cafesur");
  assert.deepEqual(guardado.etiquetas, ["la plata", "especialidad"]);

  simularRed([[/GET .*clientes\?email=eq\.cafe%40sur\.com/, { json: [{ id: UUID_1 }] }]]);
  const dup = await admin("POST", { nombre: "Otro", email: "cafe@sur.com" });
  assert.equal(dup.statusCode, 409);
});

test("registrar interacción guarda en historial y actualiza proximo_contacto y etapa", async () => {
  let inter = null;
  let patch = null;
  simularRed([
    [/GET .*clientes\?id=eq\./, { json: [{ id: UUID_1, nombre: "Café Sur", puntos: 0 }] }],
    [/POST .*cliente_interacciones$/, (l) => { inter = l.body; return { status: 201, json: [{ id: "int-1", ...l.body }] }; }],
    [/PATCH .*clientes\?id=eq\./, (l) => { patch = l.body; return { status: 200, json: [{ id: UUID_1, ...l.body }] }; }],
  ]);

  const r = await admin("POST", {
    accion: "interaccion",
    cliente_id: UUID_1,
    tipo: "muestra",
    texto: "Entregué 5 drip bags de Brasil Sertão",
    proximo_contacto: "2026-12-03",
    etapa: "muestra",
  });
  assert.equal(r.statusCode, 201);
  assert.equal(inter.tipo, "muestra");
  assert.equal(patch.proximo_contacto, "2026-12-03");
  assert.equal(patch.etapa, "muestra");
});

test("ajustar puntos Club Merla nunca deja saldo negativo y deja registro en el historial", async () => {
  let nuevoSaldo = null;
  let nota = null;
  simularRed([
    [/GET .*clientes\?id=eq\./, { json: [{ id: UUID_1, nombre: "Sofía", puntos: 100 }] }],
    [/PATCH .*clientes\?id=eq\./, (l) => { nuevoSaldo = l.body.puntos; return { status: 200, json: [{ id: UUID_1, puntos: l.body.puntos }] }; }],
    [/POST .*cliente_interacciones$/, (l) => { nota = l.body.texto; return { status: 201, json: [] }; }],
  ]);

  const r = await admin("POST", {
    accion: "puntos",
    cliente_id: UUID_1,
    delta: -250,
    motivo: "Corrección por devolución",
  });
  assert.equal(r.statusCode, 200);
  assert.equal(nuevoSaldo, 0);
  assert.equal(JSON.parse(r.body).puntos, 0);
  assert.match(nota, /-250 pts.*saldo 0.*Corrección por devolución/);
});

test("PATCH sobre un cliente que solo existía en pedidos le crea su fila en clientes", async () => {
  let creado = null;
  simularRed([
    [/GET .*clientes\?email=eq\.nuevo%40mail\.com/, { json: [] }],
    [/POST .*clientes$/, (l) => { creado = l.body; return { status: 201, json: [{ id: UUID_2, ...l.body }] }; }],
    [/PATCH .*clientes\?id=eq\./, (l) => ({ status: 200, json: [{ id: UUID_2, ...creado, ...l.body }] })],
  ]);

  const r = await admin("PATCH", {
    nombre: "Clara",
    email: "nuevo@mail.com",
    notas: "Le gusta tueste medio",
    proximo_contacto: "2026-12-05",
  });
  assert.equal(r.statusCode, 200);
  const d = JSON.parse(r.body);
  assert.equal(d.cliente.id, UUID_2);
  assert.equal(d.cliente.notas, "Le gusta tueste medio");
});

test("sin migracion-crm.sql al intentar escribir avisa exactamente qué migración falta", async () => {
  simularRed([
    [/POST .*clientes$/, { status: 400, json: { code: "PGRST204", message: "Could not find the 'etapa' column of 'clientes'" } }],
  ]);

  const r = await admin("POST", { nombre: "Lead sin migrar", telefono: "221 555 0000" });
  assert.equal(r.statusCode, 409);
  assert.equal(JSON.parse(r.body).falta, "migracion-crm.sql");
});

test("DELETE borra interacción o contacto según el parámetro", async () => {
  const llamadas = simularRed([
    [/DELETE .*cliente_interacciones\?id=eq\./, { status: 204 }],
    [/DELETE .*clientes\?id=eq\./, { status: 204 }],
  ]);

  const r1 = await admin("DELETE", null, { interaccion_id: UUID_1 });
  const r2 = await admin("DELETE", null, { id: UUID_2 });
  assert.equal(r1.statusCode, 200);
  assert.equal(r2.statusCode, 200);
  assert.equal(llamadas.length, 2);
});

// Envío manual de la confirmación al cliente, desde el botón del panel.
//
//   POST { pedido_id } → { ok: true }

const { sb } = require("../lib/supabase.js");
const { esAdmin, respuestaNoAutorizado } = require("../lib/admin.js");
const { enviarConfirmacion, enviarAvisoDespacho } = require("../lib/avisos.js");
const { enviarMail, config: configMail, motivoUltimoError } = require("../lib/brevo.js");

// Explica en criollo los rechazos más comunes de Brevo
function explicar(motivo) {
  if (/unrecognised IP|unauthorized ip|ip address/i.test(motivo)) {
    return "Brevo bloquea la IP desde la que sale el mail. Los mails de la tienda salen desde los servidores de Cloudflare, que cambian de IP: en Brevo → Seguridad → IPs autorizadas, desactivá el bloqueo de IPs para las claves API.";
  }
  if (/key not found|unauthorized|invalid api key|401/i.test(motivo)) return "La clave de Brevo (BREVO_API_KEY) no es válida o se borró: generá una nueva en Brevo y cargala en Cloudflare.";
  if (/sender/i.test(motivo)) return "Brevo no reconoce el remitente: revisá que hola@merlacoffee.com.ar siga verificado en Brevo → Remitentes.";
  if (/BREVO_API_KEY/.test(motivo)) return "Falta cargar BREVO_API_KEY en los secretos de Cloudflare.";
  return "";
}

exports.handler = async (event) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (!esAdmin(event)) return respuestaNoAutorizado();
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "Método no permitido" }) };
  }

  try {
    const { pedido_id, tipo = "confirmacion" } = JSON.parse(event.body || "{}");

    // Diagnóstico: manda un mail de prueba a la casilla del admin y devuelve
    // exactamente qué respondió Brevo
    if (tipo === "prueba") {
      const para = configMail().admin;
      const ok = await enviarMail({
        para,
        asunto: "Prueba de mails de Merla Coffee ☕",
        html: '<!doctype html><html><head><meta charset="utf-8"></head><body style="font-family:Arial,sans-serif;color:#22301f;"><p>Si te llegó este mail, los avisos de la tienda están funcionando. ☕</p></body></html>',
      });
      const motivo = ok ? "" : motivoUltimoError();
      return { statusCode: 200, headers, body: JSON.stringify({ ok, para, motivo, explicacion: explicar(motivo) }) };
    }
    if (!pedido_id) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: "Falta el pedido" }) };
    }

    const [pedido] = await sb(`pedidos?id=eq.${encodeURIComponent(pedido_id)}&select=*&limit=1`);
    if (!pedido) {
      return { statusCode: 404, headers, body: JSON.stringify({ error: "Pedido inexistente" }) };
    }
    if (!pedido.cliente_email) {
      return { statusCode: 400, headers, body: JSON.stringify({ error: "El pedido no tiene email del cliente" }) };
    }

    const enviado = tipo === "despacho"
      ? await enviarAvisoDespacho(pedido)
      : await enviarConfirmacion(pedido);
    if (!enviado) {
      const motivo = motivoUltimoError();
      return { statusCode: 502, headers, body: JSON.stringify({ error: explicar(motivo) || `No se pudo enviar el mail${motivo ? ` (${motivo})` : ""}` }) };
    }
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true, para: pedido.cliente_email, tipo }) };
  } catch (err) {
    console.error("admin-mail:", err);
    return { statusCode: 502, headers, body: JSON.stringify({ error: "No se pudo enviar el mail" }) };
  }
};

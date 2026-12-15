const TOKEN_KEY = "merla-admin-token";
const $ = (s) => document.querySelector(s);
const formato = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

function escapar(v) {
  // 0 se muestra ("0 bags"); null, undefined y false quedan vacíos
  return String(v == null || v === false ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[c]));
}
// La clave vive en sessionStorage (se borra al cerrar el navegador) o, si se
// tildó "Mantener la sesión iniciada", en localStorage. En el iPhone el panel
// agregado a inicio pierde sessionStorage cada vez que se cierra la app.
const RECORDAR_KEY = "merla-admin-recordar";
function leerAlmacen(almacen, clave) { try { return almacen.getItem(clave); } catch { return null; } }
function token() { return leerAlmacen(localStorage, TOKEN_KEY) || leerAlmacen(sessionStorage, TOKEN_KEY) || ""; }
function borrarToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
  try { sessionStorage.removeItem(TOKEN_KEY); } catch {}
}
function guardarToken(valor, recordar) {
  borrarToken();
  try { (recordar ? localStorage : sessionStorage).setItem(TOKEN_KEY, valor); } catch {}
  try { localStorage.setItem(RECORDAR_KEY, recordar ? "1" : "0"); } catch {}
}
// Los mensajes de cada sección (✅ hecho / ⚠️ error) salen como aviso flotante;
// los de formularios y diálogos, y los de estado ("Buscando…"), quedan en su lugar.
const MENSAJES_FLOTANTES = new Set(["#panel-message", "#producto-message", "#resena-message", "#cupon-message", "#pre-mensaje", "#precio-message", "#cli-mensaje"]);
function mensaje(id, texto = "", ok = false) {
  const el = $(id);
  const t = String(texto || "");
  if (MENSAJES_FLOTANTES.has(id) && /^(✅|⚠️)/.test(t)) {
    el.textContent = "";
    el.classList.remove("ok");
    avisar(t.replace(/^(✅|⚠️)\s*/, ""), { tipo: t.startsWith("⚠️") ? "error" : "ok" });
    return;
  }
  el.textContent = t;
  el.classList.toggle("ok", ok);
}

// ===== Piezas visuales compartidas =====
const SVG_TRAZO = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONO_AVISO = {
  ok: SVG_TRAZO('<path d="m5 12.5 4.5 4.5L19 7"/>'),
  error: SVG_TRAZO('<path d="M12 7v6M12 16.5v.5"/>'),
  info: SVG_TRAZO('<path d="M12 11v6M12 7.5v.5"/>'),
};

// Aviso flotante abajo: se va solo. `accion` ({ texto, fn }) agrega un botón,
// por ejemplo "Deshacer".
function avisar(texto, { tipo = "ok", accion = null, duracion } = {}) {
  let caja = $("#avisos");
  if (!caja) {
    caja = document.createElement("div");
    caja.id = "avisos";
    caja.className = "avisos";
    caja.setAttribute("role", "status");
    caja.setAttribute("aria-live", "polite");
    document.body.appendChild(caja);
  }
  const el = document.createElement("div");
  el.className = `aviso-flot aviso-flot--${tipo}`;
  el.innerHTML = `<span class="aviso-flot__ico">${ICONO_AVISO[tipo] || ICONO_AVISO.ok}</span>
    <span class="aviso-flot__texto">${escapar(texto)}</span>
    ${accion ? `<button type="button" class="aviso-flot__accion">${escapar(accion.texto)}</button>` : ""}
    <button type="button" class="aviso-flot__cerrar" aria-label="Cerrar aviso">✕</button>`;
  let timer = null;
  const cerrar = () => {
    clearTimeout(timer);
    if (!el.isConnected || el.classList.contains("aviso-flot--sale")) return;
    el.classList.add("aviso-flot--sale");
    setTimeout(() => el.remove(), 200);
  };
  el.querySelector(".aviso-flot__cerrar").addEventListener("click", cerrar);
  if (accion) {
    el.querySelector(".aviso-flot__accion").addEventListener("click", () => { cerrar(); accion.fn(); });
  }
  caja.appendChild(el);
  while (caja.children.length > 3) caja.firstElementChild.remove();
  const ms = duracion || (accion ? 6500 : tipo === "error" ? 6000 : 3200);
  const programar = () => { timer = setTimeout(cerrar, ms); };
  el.addEventListener("mouseenter", () => clearTimeout(timer));
  el.addEventListener("mouseleave", programar);
  programar();
  return cerrar;
}

// Confirmación con el diseño del panel (en vez del cartel gris del navegador).
// Devuelve una promesa: true si se confirma. El título es la pregunta («¿…?»);
// el resto del texto, separado por una línea en blanco, va como explicación.
const VERBOS_PELIGRO = /^(eliminar|borrar|rechazar|restar|desconectar|cancelar|descartar)/i;
function confirmar(texto, { titulo, boton, peligro, icono } = {}) {
  const partes = String(texto).split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const iPregunta = Math.max(0, partes.findIndex((x) => x.startsWith("¿")));
  let tituloFinal = titulo || partes[iPregunta] || "¿Confirmás?";
  let cuerpo = partes.filter((_, i) => i !== iPregunta).join("\n\n");
  // "¿Eliminar X? No se puede deshacer." → la pregunta de título y el resto abajo
  const corte = !titulo && tituloFinal.match(/^(¿[^?]+\?)\s+([\s\S]+)$/);
  if (corte) { tituloFinal = corte[1]; cuerpo = [corte[2], cuerpo].filter(Boolean).join("\n\n"); }
  let verbo = (tituloFinal.match(/^¿\s*([\p{L}]+)/u) || [])[1] || "Confirmar";
  if (/^dejar$/i.test(verbo)) verbo = "Desconectar";
  verbo = verbo.replace(/(lo|la|los|las|le|les)$/i, (m) => (verbo.length > 6 ? "" : m));
  const etiqueta = boton || verbo.charAt(0).toUpperCase() + verbo.slice(1).toLowerCase();
  const esPeligro = peligro != null ? peligro : VERBOS_PELIGRO.test(etiqueta);
  const ico = icono || (esPeligro ? (/^(eliminar|borrar)/i.test(etiqueta) ? "a-tacho" : "a-alerta")
    : /^(enviar|avisar)/i.test(etiqueta) ? "a-mail"
    : /^publicar/i.test(etiqueta) ? "a-tienda"
    : /^(sumar|reemplazar)/i.test(etiqueta) ? "a-productos"
    : /^confirmar/i.test(etiqueta) ? "a-billete" : "a-check");

  return new Promise((resolver) => {
    const dlg = document.createElement("dialog");
    dlg.className = `dlg confirmar${esPeligro ? " confirmar--peligro" : ""}`;
    dlg.innerHTML = `<form method="dialog">
        <div class="confirmar__cuerpo">
          <span class="confirmar__ico"><svg><use href="#${ico}"/></svg></span>
          <h3 class="confirmar__titulo">${escapar(tituloFinal)}</h3>
          ${cuerpo ? `<p class="confirmar__texto">${escapar(cuerpo)}</p>` : ""}
        </div>
        <div class="confirmar__botones">
          <button type="submit" value="no" class="p-btn p-sec"${esPeligro ? " autofocus" : ""}>Volver</button>
          <button type="submit" value="si" class="p-btn ${esPeligro ? "p-rojo" : "p-pri"}"${esPeligro ? "" : " autofocus"}>${escapar(etiqueta)}</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener("close", () => { resolver(dlg.returnValue === "si"); dlg.remove(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close("no"); }); // tocar afuera = volver
    dlg.showModal();
  });
}

// Monto con el 10% OFF por transferencia de un pedido de WhatsApp (sobre los
// productos, no sobre el flete). Misma cuenta que el servidor
// (cambiosPorTransferencia en admin-pedidos.js) y que la tienda.
function totalConTransferencia(p) {
  const envio = Math.max(0, Number(p.envio_costo) || 0);
  return precioTransferencia((Number(p.total) || 0) - envio) + envio;
}
const pagableConTransferencia = (p) => p && p.origen === "whatsapp" && !(Number(p.descuento_pago) > 0) && totalConTransferencia(p) < (Number(p.total) || 0);

// "Marcar cobrado" en un pedido de WhatsApp: ¿pagó por transferencia (con el
// 10% OFF) o por otro medio (precio de lista)? Devuelve la clave o null.
function elegirPago(p) {
  return new Promise((resolver) => {
    const dlg = document.createElement("dialog");
    dlg.className = "dlg confirmar";
    dlg.innerHTML = `<form method="dialog">
        <div class="confirmar__cuerpo">
          <span class="confirmar__ico"><svg><use href="#a-billete"/></svg></span>
          <h3 class="confirmar__titulo">¿Cómo pagó ${escapar(numeroDe(p))}?</h3>
          <p class="confirmar__texto">${p.cliente_email ? `Se descuenta el stock, se suman los puntos y le llega la confirmación a ${escapar(p.cliente_email)}.` : "Se descuenta el stock. El pedido no tiene email: no le llega confirmación."}</p>
        </div>
        <div class="confirmar__botones confirmar__botones--pago">
          <button type="submit" value="transferencia" class="p-btn p-pri" autofocus>Transferencia · ${formato.format(totalConTransferencia(p))}</button>
          <button type="submit" value="otro" class="p-btn p-sec">Otro medio · ${formato.format(p.total || 0)}</button>
          <button type="submit" value="" class="p-btn p-texto">Volver</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener("close", () => { resolver(dlg.returnValue || null); dlg.remove(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(""); });
    dlg.showModal();
  });
}

// "Ajustar monto": cuánto se cobró de verdad y por qué. Devuelve
// { total, motivo } o null si se cancela.
const MOTIVOS_AJUSTE = ["Cupón que me olvidé de aplicar", "Descuento a conocido/a", "Redondeo", "Cobré de más, lo devolví"];
function pedirAjuste(p) {
  return new Promise((resolver) => {
    const envio = Math.max(0, Number(p.envio_costo) || 0);
    const dlg = document.createElement("dialog");
    dlg.className = "dlg confirmar ajuste";
    dlg.innerHTML = `<form method="dialog">
        <div class="confirmar__cuerpo">
          <span class="confirmar__ico"><svg><use href="#a-editar"/></svg></span>
          <h3 class="confirmar__titulo">Ajustar lo cobrado en ${escapar(numeroDe(p))}</h3>
          <p class="confirmar__texto">Hoy figura <strong>${formato.format(p.total || 0)}</strong>. Poné lo que de verdad cobraste; ${p.cliente_email ? "los puntos del cliente se corrigen solos." : "el pedido no tiene email, así que no hay puntos que corregir."}</p>
          <label class="ajuste__campo">Monto cobrado
            <input type="number" min="${envio}" step="1" inputmode="numeric" data-ajuste-total value="${Number(p.total) || 0}" required>
          </label>
          <div class="ajuste__rapido">
            <button type="button" class="ajuste__chip" data-ajuste-pct="10">−10%</button>
            <button type="button" class="ajuste__chip" data-ajuste-pct="15">−15%</button>
            <button type="button" class="ajuste__chip" data-ajuste-pct="20">−20%</button>
          </div>
          <p class="ajuste__dif" data-ajuste-dif></p>
          <label class="ajuste__campo">Motivo <small>(queda anotado en el pedido)</small>
            <input data-ajuste-motivo maxlength="120" list="ajuste-motivos" required placeholder="ej. Cupón que me olvidé de aplicar">
            <datalist id="ajuste-motivos">${MOTIVOS_AJUSTE.map((m) => `<option value="${escapar(m)}">`).join("")}</datalist>
          </label>
          <div class="ajuste__rapido">${MOTIVOS_AJUSTE.slice(0, 2).map((m) => `<button type="button" class="ajuste__chip" data-ajuste-motivo-rapido="${escapar(m)}">${escapar(m)}</button>`).join("")}</div>
        </div>
        <div class="confirmar__botones">
          <button type="button" value="no" class="p-btn p-sec" data-ajuste-volver>Volver</button>
          <button type="submit" value="si" class="p-btn p-pri">Guardar monto</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
    const total = dlg.querySelector("[data-ajuste-total]");
    const motivo = dlg.querySelector("[data-ajuste-motivo]");
    const dif = () => {
      const n = Math.round(Number(total.value));
      const d = n - (Number(p.total) || 0);
      dlg.querySelector("[data-ajuste-dif]").textContent = !Number.isFinite(n) || !d ? "" : `${d < 0 ? "Descuento" : "Recargo"} de ${formato.format(Math.abs(d))}`;
    };
    total.addEventListener("input", dif);
    let resultado = null;
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-ajuste-volver]")) return dlg.close();
      const pct = e.target.closest("[data-ajuste-pct]");
      if (pct) {
        const productos = (Number(p.total) || 0) - envio;
        total.value = Math.round(productos * (1 - Number(pct.dataset.ajustePct) / 100)) + envio;
        dif();
      }
      const rapido = e.target.closest("[data-ajuste-motivo-rapido]");
      if (rapido) motivo.value = rapido.dataset.ajusteMotivoRapido;
    });
    dlg.querySelector("form").addEventListener("submit", (e) => {
      const n = Math.round(Number(total.value));
      if (!Number.isFinite(n) || n === (Number(p.total) || 0) || !motivo.value.trim()) {
        e.preventDefault();
        (!motivo.value.trim() ? motivo : total).focus();
        return;
      }
      resultado = { total: n, motivo: motivo.value.trim() };
    });
    dlg.addEventListener("close", () => { resolver(resultado); dlg.remove(); });
    dlg.showModal();
    total.select();
  });
}

// Lugar reservado mientras carga (en vez de "Cargando…")
function esqueleto(n = 3, variante = "") {
  return `<div class="esq" aria-hidden="true">${`<div class="esq__fila${variante ? ` esq__fila--${variante}` : ""}"></div>`.repeat(n)}</div>`;
}
function esqueletoSiVacio(selector, n, variante) {
  const el = $(selector);
  if (el && !el.children.length) el.innerHTML = esqueleto(n, variante);
}

// Lista vacía con ícono, explicación y (si hay) un botón para empezar
function estadoVacio({ icono = "a-check", titulo, texto = "", boton = "" }) {
  return `<div class="vacio">
      <span class="vacio__ico"><svg><use href="#${icono}"/></svg></span>
      ${titulo ? `<p class="vacio__titulo">${escapar(titulo)}</p>` : ""}
      ${texto ? `<p class="vacio__texto">${texto}</p>` : ""}
      ${boton}
    </div>`;
}

// Iniciales con un color propio por persona (siempre el mismo para el mismo nombre)
function avatar(nombre, chico = false) {
  const limpio = String(nombre || "").replace(/@.*/, "").replace(/[^\p{L}\p{N} ]/gu, " ").trim();
  const palabras = limpio.split(/\s+/).filter(Boolean);
  const iniciales = ((palabras[0] || "?")[0] + (palabras.length > 1 ? palabras[palabras.length - 1][0] : (palabras[0] || "")[1] || "")).toUpperCase();
  let h = 0;
  for (const c of limpio.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `<span class="avatar${chico ? " avatar--sm" : ""}" style="--h:${h}" aria-hidden="true">${escapar(iniciales)}</span>`;
}

document.addEventListener("click", (e) => {
  const enfocar = e.target.closest("[data-enfocar]");
  if (enfocar) { const campo = $(enfocar.dataset.enfocar); if (campo) { campo.scrollIntoView({ behavior: "smooth", block: "center" }); campo.focus({ preventScroll: true }); } return; }
  const clic = e.target.closest("[data-clic]");
  if (clic && $(clic.dataset.clic)) $(clic.dataset.clic).click();
});

// ===== Tema: automático (el del sistema), claro u oscuro; se recuerda por dispositivo =====
const TEMA_KEY = "merla-admin-tema";
const TEMAS = ["auto", "claro", "oscuro"];
const NOMBRE_TEMA = { auto: "Auto", claro: "Claro", oscuro: "Oscuro" };
function temaActual() { const t = leerAlmacen(localStorage, TEMA_KEY); return TEMAS.includes(t) ? t : "auto"; }
function aplicarTema(tema) {
  const raiz = document.documentElement;
  if (tema === "auto") delete raiz.dataset.tema; else raiz.dataset.tema = tema;
  const oscuro = tema === "oscuro" || (tema === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = oscuro ? "#161b15" : "#2f4a36";
  const valor = $("#nav-tema-valor");
  if (valor) valor.textContent = NOMBRE_TEMA[tema];
  const uso = document.querySelector("#nav-tema use");
  if (uso) uso.setAttribute("href", oscuro ? "#a-luna" : "#a-sol");
}

async function api(url, opciones = {}) {
  let res;
  try {
    res = await fetch(url, {
      ...opciones,
      headers: { "Content-Type": "application/json", "X-Admin-Token": token(), ...(opciones.headers || {}) },
    });
  } catch {
    // "Failed to fetch": el pedido no llegó al servidor (sin conexión, se cortó
    // la red o la página quedó abierta en otra dirección). Dicho en criollo:
    throw new Error("No se pudo conectar con el servidor. Revisá la conexión a internet, recargá el panel y probá de nuevo.");
  }
  const data = await res.json().catch(() => ({}));
  // Clave vieja o cambiada (por ejemplo, una sesión guardada): volver al login
  if (res.status === 401 && !$("#panel").hidden) {
    cerrarSesion("Tu sesión venció o la clave cambió. Entrá de nuevo.");
  }
  if (!res.ok) throw new Error(data.error || "No se pudo completar la operación");
  return data;
}

// número legible del pedido (#0001); antes de la migración usa el id como respaldo
function numeroDe(p) {
  return p.numero ? numeroPedido(p.numero) : "#" + String(p.id).slice(0, 8).toUpperCase();
}
const CANALES = { mercadopago: "Mercado Pago", whatsapp: "WhatsApp", modo: "MODO", mayorista: "Mayorista", directa: "Venta directa" };

// Etiqueta del método con que se pagó en MP (lo guarda el webhook al acreditarse)
function etiquetaMetodoMp(clave) {
  const m = METODOS_MP.find((x) => x.clave === clave);
  return m ? m.etiqueta : null;
}

// Selector del método de pago, solo en pedidos de Mercado Pago. El webhook lo
// completa solo; esto es para corregirlo (pedidos viejos, o cuando MP informa
// un medio que cae en "otros"). Cambia qué comisión se resta en Insights.
function selectorMetodoMp(p) {
  if (p.origen !== "mercadopago") return "";
  const opciones = [{ clave: "", etiqueta: "Sin especificar" }].concat(METODOS_MP)
    .map((m) => `<option value="${m.clave}"${(p.mp_metodo || "") === m.clave ? " selected" : ""}>${escapar(m.etiqueta)}</option>`)
    .join("");
  return `<div class="pedido__pago">
      <span class="pedido__pago-label">💳 Pagó con</span>
      <select class="pedido__metodo" data-metodo data-id="${escapar(p.id)}" aria-label="Método de pago de Mercado Pago">${opciones}</select>
      <span class="pedido__metodo-estado" data-metodo-estado></span>
    </div>`;
}

const NOMBRES_PROVEEDOR = { local: "Cadetería propia", zipnova: "Zipnova", andreani: "Andreani", paqar: "Paqar" };

function proveedorDeEnvio(envio) {
  if (!envio) return "";
  if (envio.proveedor && NOMBRES_PROVEEDOR[envio.proveedor]) return NOMBRES_PROVEEDOR[envio.proveedor];
  const grupo = String(envio.opcionGrupo || "");
  if (grupo.startsWith("local:")) return "Cadetería propia";
  if (grupo.startsWith("paqar:")) return "Paqar";
  if (grupo.startsWith("andreani:")) return "Andreani";
  if (grupo) return "Zipnova";
  return "";
}

// Línea de entrega para la tarjeta del pedido (retiro, local La Plata, domicilio o sucursal)
function renderEntrega(envio, envioCosto) {
  if (!envio || !envio.metodo) return "";
  if (envio.metodo === "retiro") return `<p class="pedido__extra">🏪 Retiro sin cargo (La Plata)</p>`;
  const esSucursal = envio.opcionTipo === "sucursal";
  const esLocal = envio.proveedor === "local" || String(envio.opcionGrupo || "").startsWith("local:");
  const prov = proveedorDeEnvio(envio);
  const correo = [envio.transportista, envio.servicio].filter(Boolean).map(escapar).join(" · ");
  const costoTexto = envio.gratis ? "Gratis" : Number(envioCosto) > 0 ? formato.format(envioCosto) : "";
  const metaCorreo = [
    esLocal ? "" : correo,
    prov && !esLocal && `vía ${escapar(prov)}`,
    costoTexto,
  ].filter(Boolean).join(" · ");
  const titulo = esLocal ? "🛵 Envío en La Plata" : esSucursal ? "🏤 Envío a sucursal" : "📦 Envío a domicilio";
  const cabecera = metaCorreo ? `<strong>${titulo}</strong> (${metaCorreo})` : `<strong>${titulo}</strong>`;

  if (esSucursal) {
    const suc = envio.sucursal || {};
    const punto = [suc.descripcion, suc.direccion].filter(Boolean).map(escapar).join(" — ");
    const loc = [envio.ciudad, envio.provincia, envio.cp && `CP ${envio.cp}`].filter(Boolean).map(escapar).join(", ");
    const partes = [
      punto,
      loc,
      envio.nombre && `Retira: ${escapar(envio.nombre)}`,
      envio.telefono && `Tel ${escapar(envio.telefono)}`,
      envio.notas && escapar(envio.notas),
    ].filter(Boolean);
    return `<p class="pedido__extra">${cabecera}${partes.length ? ` — ${partes.join(" · ")}` : ""}</p>`;
  }

  const dir = [envio.direccion, envio.ciudad, envio.provincia, envio.cp && `CP ${envio.cp}`].filter(Boolean).map(escapar).join(", ");
  return `<p class="pedido__extra">${cabecera}: ${escapar(envio.nombre)}${dir ? ` — ${dir}` : ""}${envio.telefono ? " · Tel " + escapar(envio.telefono) : ""}${envio.notas ? " · " + escapar(envio.notas) : ""}</p>`;
}

// Texto limpio para copiar en 1 click y pegar en MiCorreo / Zipnova / Andreani
function textoCopiarEnvio(p) {
  const e = p.envio || {};
  const lineas = [`Pedido ${numeroDe(p)}`];
  if (e.nombre) lineas.push(`Destinatario: ${e.nombre}`);
  if (e.telefono) lineas.push(`Tel: ${e.telefono}`);
  if (p.cliente_email) lineas.push(`Email: ${p.cliente_email}`);
  const correo = [e.transportista, e.servicio].filter(Boolean).join(" · ");
  if (e.opcionTipo === "sucursal") {
    lineas.push(`Modalidad: Sucursal${correo ? ` (${correo})` : ""}`);
    if (e.sucursal) {
      const suc = [e.sucursal.descripcion, e.sucursal.direccion].filter(Boolean).join(" — ");
      if (suc) lineas.push(`Sucursal: ${suc}`);
    }
  } else {
    lineas.push(`Modalidad: Domicilio${correo ? ` (${correo})` : ""}`);
    if (e.direccion) lineas.push(`Dirección: ${e.direccion}`);
  }
  const loc = [e.ciudad, e.provincia, e.cp && `CP ${e.cp}`].filter(Boolean).join(", ");
  if (loc) lineas.push(`Localidad: ${loc}`);
  if (e.notas) lineas.push(`Notas: ${e.notas}`);
  return lineas.join("\n");
}

// ===== Contacto rápido del pedido =====
// Cada dato se copia de un toque y, si hay teléfono, los mensajes de WhatsApp
// salen escritos según la etapa (sin teléfono, se copian para pegarlos).
function direccionDe(p) {
  const e = p.envio || {};
  if (esRetiro(p)) return "";
  if (e.opcionTipo === "sucursal") {
    return [e.sucursal && e.sucursal.descripcion, e.sucursal && e.sucursal.direccion].filter(Boolean).join(" — ");
  }
  return [e.direccion, e.ciudad, e.provincia, e.cp && `CP ${e.cp}`].filter(Boolean).join(", ");
}

function mensajesPedido(p, conTelefono) {
  const e = p.envio || {};
  const pila = String(e.nombre || "").trim().split(/\s+/)[0] || "";
  const saludo = pila ? `¡Hola ${pila}!` : "¡Hola!";
  const num = numeroDe(p);
  const etapa = etapaDe(p);
  const lista = [];
  if (etapa === "por_cobrar") {
    lista.push({ etiqueta: "Recordar el pago", texto: `${saludo} Te escribo de Merla Coffee ☕ por tu pedido ${num} de ${formato.format(p.total || 0)}. ¿Pudiste hacer la transferencia? Cuando la hagas, pasame el comprobante por acá y lo preparamos.` });
  }
  if (etapa === "por_preparar") {
    lista.push({ etiqueta: "Confirmar el pedido", texto: `${saludo} ¡Gracias por tu compra! Ya estamos preparando tu pedido ${num} de Merla Coffee ☕ Te aviso apenas ${esRetiro(p) ? "esté listo para retirar" : "salga"}.` });
  }
  if (etapa === "en_camino") {
    if (esRetiro(p)) {
      lista.push({ etiqueta: "Listo para retirar", texto: `${saludo} Tu pedido ${num} de Merla Coffee ya está listo para retirar ☕ ¿Qué día y horario te queda cómodo?` });
    } else if (esEnvioLocal(p)) {
      lista.push({ etiqueta: "Va en camino", texto: `${saludo} Tu pedido ${num} de Merla Coffee ya está en camino 🛵 ¡Que lo disfrutes!` });
    } else {
      const link = p.tracking_url || urlTracking(e.transportista, p.tracking_codigo);
      const correo = e.transportista ? ` por ${e.transportista}` : "";
      lista.push({
        etiqueta: "Ya salió",
        texto: p.tracking_codigo
          ? `${saludo} Tu pedido ${num} de Merla Coffee ya salió${correo} 📦 El código de seguimiento es ${p.tracking_codigo}${link ? `: ${link}` : ""}`
          : `${saludo} Tu pedido ${num} de Merla Coffee ya salió${correo} 📦 Apenas tenga el código de seguimiento te lo paso.`,
      });
    }
  }
  if (etapa === "entregados") {
    lista.push({ etiqueta: "¿Llegó bien?", texto: `${saludo} ¿Cómo llegó tu pedido ${num}? Espero que lo estés disfrutando ☕ Cualquier cosa, escribime.` });
  }
  if (conTelefono) lista.push({ etiqueta: "Mensaje libre", texto: `${saludo} Te escribo de Merla Coffee por tu pedido ${num}. ` });
  return lista;
}

function bloqueContacto(p) {
  const e = p.envio || {};
  const datos = [
    ["Teléfono", e.telefono],
    ["Email", p.cliente_email],
    [e.opcionTipo === "sucursal" ? "Sucursal" : "Dirección", direccionDe(p)],
    ["Seguimiento", p.tracking_codigo],
  ].filter(([, v]) => v && String(v).trim());
  const tel = telWhatsapp(e.telefono);
  const cerrado = p.estado === "cancelado" || p.estado === "rechazado";
  const mensajes = cerrado ? [] : mensajesPedido(p, Boolean(tel));
  if (!datos.length && !mensajes.length) return "";
  const chips = datos.map(([etiqueta, valor]) => `<button type="button" class="dato" data-action="copiar-dato" data-valor="${escapar(valor)}" data-etiqueta="${escapar(etiqueta)}" title="Copiar ${escapar(etiqueta.toLowerCase())}">
        <small>${escapar(etiqueta)}</small><span>${escapar(valor)}</span><svg class="ico" aria-hidden="true"><use href="#a-copiar"/></svg>
      </button>`).join("");
  const botones = mensajes.map((m) => tel
    ? `<a class="p-btn p-sec p-sm" href="https://wa.me/${tel}?text=${encodeURIComponent(m.texto)}" target="_blank" rel="noopener"><svg class="ico"><use href="#a-chat"/></svg>${escapar(m.etiqueta)}</a>`
    : `<button type="button" class="p-btn p-sec p-sm" data-action="copiar-dato" data-valor="${escapar(m.texto)}" data-etiqueta="Mensaje"><svg class="ico"><use href="#a-copiar"/></svg>${escapar(m.etiqueta)}</button>`).join("");
  return `<section class="contacto" aria-label="Contacto">
      ${chips ? `<div class="contacto__datos">${chips}</div>` : ""}
      ${botones ? `<div class="contacto__wa"><span class="contacto__titulo">${tel ? "WhatsApp" : "Mensaje para copiar"}</span>${botones}</div>` : ""}
    </section>`;
}

// Bloque operativo de despacho en cada pedido cobrado: estado de entrega,
// código de tracking, botón de copiar datos y envío de mail de despacho.
function panelDespacho(p) {
  if (p.estado !== "aprobado") return "";
  const envio = p.envio || {};
  const esEnvio = envio.metodo === "envio";
  const esLocal = envio.proveedor === "local" || String(envio.opcionGrupo || "").startsWith("local:");
  const tieneMigracion = p.estado_entrega !== undefined;
  if (!esEnvio && !tieneMigracion) return "";

  const estadoActual = p.estado_entrega || "pendiente";
  const opcionesEstado = ESTADOS_ENTREGA
    .filter((e) => (esEnvio ? e.clave !== "listo_retiro" : e.clave !== "despachado"))
    .map((e) => `<option value="${e.clave}"${estadoActual === e.clave ? " selected" : ""}>${escapar(e.etiqueta)}</option>`)
    .join("");

  const linkTracking = p.tracking_url || urlTracking(envio.transportista, p.tracking_codigo);
  const textoAviso = esEnvio ? (esLocal ? "Avisar en camino" : "Avisar despacho") : "Avisar listo";

  return `<div class="pedido__despacho" data-despacho="${escapar(p.id)}">
      <div class="pedido__despacho-fila">
        ${tieneMigracion ? `<span class="pedido__despacho-label">Entrega</span>
        <select data-estado-entrega data-id="${escapar(p.id)}" aria-label="Estado de entrega">${opcionesEstado}</select>
        <span class="pedido__metodo-estado" data-despacho-estado></span>` : ""}
        ${esEnvio ? `<button type="button" class="p-btn p-sec p-sm" data-action="copiar-envio" data-id="${escapar(p.id)}"><svg class="ico"><use href="#a-copiar"/></svg><span>Copiar envío</span></button>` : ""}
        ${p.cliente_email ? `<button type="button" class="p-btn p-pri p-sm" data-action="avisar-despacho" data-id="${escapar(p.id)}"><svg class="ico"><use href="#a-mail"/></svg>${textoAviso}</button>` : ""}
        ${tieneMigracion && estadoActual !== "entregado"
          ? `<button type="button" class="p-btn p-ok p-sm" data-action="marcar-entregado" data-id="${escapar(p.id)}"><svg class="ico"><use href="#a-check"/></svg>Marcar entregado</button>`
          : ""}
      </div>
      ${tieneMigracion && esEnvio && !esLocal ? `<div class="pedido__despacho-fila">
        <div class="pedido__tracking">
          <input type="text" data-tracking-input placeholder="Código de seguimiento (ej. 0000123456)" value="${escapar(p.tracking_codigo || "")}" aria-label="Código de seguimiento">
          <button type="button" class="p-btn p-sec p-sm" data-action="guardar-tracking" data-id="${escapar(p.id)}">Guardar</button>
        </div>
        ${linkTracking ? `<a class="pedido__tracking-link" href="${escapar(linkTracking)}" target="_blank" rel="noopener">Seguir ↗</a>` : ""}
      </div>` : ""}
    </div>`;
}

// Confirmación de "Cancelar" (pedidos ya cobrados), dentro de la tarjeta: dice
// exactamente qué se revierte y deja elegir si las unidades vuelven al stock
// (a veces el café ya se entregó o se perdió). Lo ejecuta `cancelar_pedido` en
// la base; la plata no se devuelve desde acá.
function panelCancelar(p) {
  const unidades = (p.items || []).reduce((t, i) => t + (Number(i.unidades) || 0), 0);
  const efectos = [];
  if (p.cliente_email && p.puntos_ganados) efectos.push(`se le quitan los ${escapar(p.puntos_ganados)} puntos que sumó`);
  if (p.cliente_email && p.puntos_canjeados) efectos.push(`se le devuelven los ${escapar(p.puntos_canjeados)} puntos que canjeó`);
  if (p.cliente_email && p.cupon) efectos.push(`el cupón ${escapar(p.cupon)} le queda libre para volver a usarlo`);
  const plata = p.origen === "mercadopago"
    ? "La plata no se devuelve sola: devolvela desde Mercado Pago."
    : "Si ya te pagó, la plata se la devolvés vos.";
  return `<div class="pedido__cancelar" data-cancelar hidden>
      <p><strong>¿Cancelar el pedido ${escapar(numeroDe(p))}?</strong> Deja de contar como venta${efectos.length ? `, ${efectos.join(", ")}` : ""}. ${plata}</p>
      <label class="pedido__cancelar-stock"><input type="checkbox" data-cancelar-stock checked> Devolver ${unidades === 1 ? "la unidad" : `las ${unidades} unidades`} al stock</label>
      <div class="pedido__cancelar-botones">
        <button type="button" data-action="cancelar-volver">Volver</button>
        <button type="button" class="pedido__cancelar-ok" data-action="cancelar-confirmar" data-id="${escapar(p.id)}">Sí, cancelar el pedido</button>
      </div>
    </div>`;
}

// ===== Pedidos =====
let pedidosCache = [];
let filtroCanal = "todos";
// Búsqueda: los resultados viven aparte de pedidosCache para que Insights siga
// calculando sobre todos los pedidos y no sobre lo que quedó filtrado.
let busqueda = "";
let pedidosBusqueda = null; // null = sin búsqueda activa

// ===== Pedidos por etapa =====
// La lista se ordena por lo que hay que hacer con cada pedido (cobrar →
// preparar → en camino → entregado), no por canal. Cada pedido es un renglón
// con su próximo paso; al tocarlo se abre el detalle completo (tarjetaPedido).
// Los carritos de Mercado Pago sin pagar no son trabajo: solo están en "Todos".
const ETAPAS = {
  por_cobrar: { nombre: "Por cobrar", vacio: "No hay pedidos esperando el pago.", ayuda: "Pedidos de WhatsApp o cargados a mano que todavía no pagaron. Al marcarlos cobrados se descuenta el stock y se suman los puntos." },
  por_preparar: { nombre: "Por preparar", vacio: "Nada por preparar 🎉", ayuda: "Cobrados y todavía sin salir, del más viejo al más nuevo. Tocá «Marcar enviado» cuando lo despaches (ahí tenés los datos para cargar en Andreani)." },
  en_camino: { nombre: "En camino", vacio: "No hay pedidos en camino.", ayuda: "Despachados o listos para retirar. Marcalos entregados cuando lleguen." },
  entregados: { nombre: "Entregados", vacio: "Todavía no hay pedidos entregados.", ayuda: "" },
  todos: { nombre: "Todos", vacio: "No hay pedidos todavía.", ayuda: "Todo, incluidos los carritos de Mercado Pago sin pagar y los cancelados." },
};
let etapaPedidos = "por_preparar";
let pedidoAbierto = null; // id del pedido con el detalle abierto

function etapaDe(p) {
  if (p.estado === "pendiente") return ORIGENES_MANUALES.includes(p.origen) || p.origen === "whatsapp" ? "por_cobrar" : "carrito";
  if (p.estado !== "aprobado") return "cerrado"; // cancelado o rechazado
  const e = p.estado_entrega || "pendiente";
  if (e === "entregado") return "entregados";
  if (e === "despachado" || e === "listo_retiro") return "en_camino";
  return "por_preparar";
}

const esRetiro = (p) => !p.envio || p.envio.metodo !== "envio";
const esEnvioLocal = (p) => !esRetiro(p) && (p.envio.proveedor === "local" || String(p.envio.opcionGrupo || "").startsWith("local:"));

function resumenEntrega(p) {
  const e = p.envio || {};
  if (esRetiro(p)) return "🏪 Retiro";
  if (esEnvioLocal(p)) return "🛵 La Plata";
  const modo = e.opcionTipo === "sucursal" ? "sucursal" : "domicilio";
  return `📦 ${e.transportista || "Envío"} · ${modo}`;
}

function hace(fecha) {
  const min = Math.max(0, Math.round((Date.now() - new Date(fecha)) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

function accionPrincipal(p, etapa) {
  const id = escapar(p.id);
  if (etapa === "por_cobrar") return `<button class="p-btn p-sec fp__btn" data-action="aprobar" data-id="${id}"><svg class="ico"><use href="#a-billete"/></svg>Marcar cobrado</button>`;
  if (etapa === "por_preparar") return `<button class="p-btn p-pri fp__btn" data-action="despachar" data-id="${id}">${esRetiro(p) ? `<svg class="ico"><use href="#a-tienda"/></svg>Listo para retirar` : `<svg class="ico"><use href="#a-camion"/></svg>Marcar enviado`}</button>`;
  if (etapa === "en_camino") return `<button class="p-btn p-ok fp__btn" data-action="marcar-entregado" data-id="${id}"><svg class="ico"><use href="#a-check"/></svg>Entregado</button>`;
  const etiqueta = { entregados: "Entregado", carrito: "Sin pagar", cerrado: p.estado }[etapa] || p.estado;
  return `<span class="fp__estado fp__estado--${escapar(etapa)}">${escapar(etiqueta)}</span>`;
}

function filaPedido(p) {
  const etapa = etapaDe(p);
  const items = p.items || [];
  const resumen = items.length ? `${items[0].qty}× ${items[0].nombre}${items.length > 1 ? ` +${items.length - 1} más` : ""}` : "";
  const nombre = (p.envio && p.envio.nombre) || p.cliente_email || "Sin datos";
  const demorado = etapa === "por_preparar" && Date.now() - new Date(p.creado) > 48 * 3600 * 1000;
  return `<article class="fp fp--${escapar(etapa)}${demorado ? " fp--demorado" : ""}${p.id === pedidoAbierto ? " fp--abierto" : ""}" data-abrir="${escapar(p.id)}" tabindex="0">
      <span class="fp__num">${escapar(numeroDe(p))}</span>
      <span class="fp__quien">${avatar(nombre)}<strong>${escapar(nombre)}</strong><small>${escapar(resumen)}</small></span>
      <span class="fp__meta">
        <span class="canal canal--${escapar(p.origen)}">${escapar(CANALES[p.origen] || p.origen || "—")}</span>
        <span class="fp__entrega">${escapar(resumenEntrega(p))}</span>
        <span class="fp__edad"${demorado ? ' title="Hace más de 48 h que está cobrado"' : ""}>${demorado ? "⚠️ " : ""}${escapar(hace(p.creado))}</span>
      </span>
      <strong class="fp__total">${formato.format(p.total || 0)}${(() => {
        const g = etapa !== "carrito" && etapa !== "cerrado" ? costoYGanancia(p) : null;
        return g ? `<small class="fp__ganancia${g.margen < 0 ? " fp__ganancia--negativa" : ""}" title="Costo ${formato.format(Math.round(g.costo + g.comision))}">gana ${formato.format(Math.round(g.margen))}</small>` : "";
      })()}</strong>
      <span class="fp__accion">${accionPrincipal(p, etapa)}</span>
    </article>`;
}

function renderPedidos() {
  const contenedor = $("#pedidos");
  const base = pedidosBusqueda || pedidosCache;

  // Cuántos hay en cada etapa (sobre todos los pedidos, no sobre la búsqueda)
  const cuentas = {};
  for (const p of pedidosCache) cuentas[etapaDe(p)] = (cuentas[etapaDe(p)] || 0) + 1;
  document.querySelectorAll("#etapas [data-etapa]").forEach((b) => {
    b.classList.toggle("etapa-activa", b.dataset.etapa === etapaPedidos && !pedidosBusqueda);
    const n = b.querySelector("[data-cuenta]");
    if (n) { const c = cuentas[b.dataset.etapa] || 0; n.textContent = c || ""; n.hidden = !c; }
  });
  const carritos = cuentas.carrito || 0;
  const ayuda = pedidosBusqueda ? `Resultados de “${busqueda}” en todas las etapas.` : ETAPAS[etapaPedidos].ayuda +
    (etapaPedidos === "por_cobrar" && carritos ? ` Los ${carritos} carrito${carritos === 1 ? "" : "s"} de Mercado Pago sin pagar están en «Todos».` : "");
  $("#etapa-ayuda").textContent = ayuda;
  $("#etapa-ayuda").hidden = !ayuda;
  $("#lista-preparar").hidden = Boolean(pedidosBusqueda) || etapaPedidos !== "por_preparar" || !cuentas.por_preparar;

  // Con búsqueda activa se ven todas las etapas
  let lista = pedidosBusqueda || etapaPedidos === "todos" ? base : base.filter((p) => etapaDe(p) === etapaPedidos);
  if (filtroCanal !== "todos") lista = lista.filter((p) => p.origen === filtroCanal);
  // La cola de trabajo va del más viejo al más nuevo; el resto, al revés
  if (!pedidosBusqueda && ["por_preparar", "en_camino"].includes(etapaPedidos)) {
    lista = [...lista].sort((a, b) => new Date(a.creado) - new Date(b.creado));
  }

  if (!lista.length) {
    const canal = filtroCanal !== "todos" ? ` de ${CANALES[filtroCanal] || filtroCanal}` : "";
    const alDia = ["por_cobrar", "por_preparar", "en_camino"].includes(etapaPedidos);
    contenedor.innerHTML = pedidosBusqueda
      ? estadoVacio({ icono: "a-pedidos", titulo: "Sin resultados", texto: `Ningún pedido${escapar(canal)} coincide con “${escapar(busqueda)}”. Probá con el email completo o el número (#0123).` })
      : canal
        ? estadoVacio({ icono: "a-pedidos", titulo: "Nada por acá", texto: `No hay pedidos${escapar(canal)} en «${escapar(ETAPAS[etapaPedidos].nombre)}».` })
        : estadoVacio({ icono: alDia ? "a-check" : "a-pedidos", titulo: alDia ? "Todo al día" : "Sin pedidos", texto: escapar(ETAPAS[etapaPedidos].vacio.replace(" 🎉", "")) });
  } else {
    contenedor.innerHTML = lista.map(filaPedido).join("");
  }
  renderDetalle();
}

// Detalle completo de un pedido (todo lo que antes era la tarjeta)
function tarjetaPedido(p) {
    const lineas = (p.items || []).map((i) => `<li><span>${escapar(i.qty)}× ${escapar(i.nombre)}</span> <span>${formato.format(i.precio_unitario * i.qty)}</span></li>`).join("");
    const fecha = new Date(p.creado).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });
    const canal = CANALES[p.origen] || p.origen || "—";
    const esManual = ORIGENES_MANUALES.includes(p.origen);
    const aprobable = p.estado === "pendiente" && (p.origen === "whatsapp" || esManual);
    const cancelable = p.estado === "aprobado"; // ya cobrado, de cualquier canal
    const datosCliente = esManual || (p.envio && p.envio.metodo === "retiro") ? p.envio || {} : null;
    const cliente = datosCliente && datosCliente.nombre
      ? `<p class="pedido__extra">Cliente: ${escapar(datosCliente.nombre)}${datosCliente.metodo === "retiro" && datosCliente.notas ? ` · ${escapar(datosCliente.notas)}` : ""}</p>`
      : "";
    const cupon = p.cupon ? `<p class="pedido__extra">Cupón ${escapar(p.cupon)}: -${formato.format(p.descuento_cupon || 0)}</p>` : "";
    const puntos = p.cliente_email ? `<p class="pedido__extra">Puntos: +${p.puntos_ganados}${p.puntos_canjeados ? ` · canje -${p.puntos_canjeados}` : ""}</p>` : "";
    const entrega = renderEntrega(p.envio, p.envio_costo);
    const metodoPago = METODOS_PAGO_MANUAL.find((m) => m.clave === p.metodo_pago);
    const pago = [
      p.descuento_cantidad ? `Descuento por cantidad: -${formato.format(p.descuento_cantidad)}` : "",
      p.descuento_pago ? `Descuento por transferencia: -${formato.format(p.descuento_pago)}` : "",
      Number(p.ajuste) ? `Ajuste a mano: ${Number(p.ajuste) < 0 ? "-" : "+"}${formato.format(Math.abs(Number(p.ajuste)))}${p.ajuste_motivo ? ` (${escapar(p.ajuste_motivo)})` : ""}` : "",
      metodoPago ? `Pago: ${escapar(metodoPago.etiqueta)}` : "",
    ].filter(Boolean).map((t) => `<p class="pedido__extra">${t}</p>`).join("");
    // undefined = falta la migración: sin dato, no se muestra como "sin enviar"
    const estadoMail = p.cliente_email && p.confirmacion_enviada !== undefined
      ? `<p class="pedido__extra mail-estado${p.confirmacion_enviada ? " mail-estado--enviada" : ""}">${p.confirmacion_enviada
          ? `✅ Confirmación enviada el ${escapar(new Date(p.confirmacion_enviada).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" }))}`
          : "✉️ Confirmación sin enviar"}</p>`
      : "";
    const chipEntrega = p.estado === "aprobado" && p.estado_entrega
      ? (() => {
          const meta = ESTADOS_ENTREGA.find((e) => e.clave === p.estado_entrega);
          return meta ? `<span class="despacho-chip despacho-chip--${escapar(p.estado_entrega)}">${escapar(meta.etiqueta)}</span>` : "";
        })()
      : "";
    return `<article class="pedido pedido--${escapar(p.estado)}">
      <div class="pedido__top">
        <div class="pedido__top-izq">
          <span class="pedido__num">${escapar(numeroDe(p))}</span>
          <span class="estado">${escapar(p.estado)}</span>
          <span class="canal canal--${escapar(p.origen)}">${escapar(canal)}</span>
          ${chipEntrega}
        </div>
        <time>${fecha}</time>
      </div>
      <ul>${lineas}</ul>
      <div class="pedido__meta">
        <span class="pedido__email">${escapar(p.cliente_email || "Sin email")}</span>
        <strong>${formato.format(p.total)}</strong>
      </div>
      ${bloqueGanancia(p)}
      ${bloqueContacto(p)}
      ${cliente}${pago}${cupon}${puntos}${entrega}${estadoMail}${selectorMetodoMp(p)}${panelDespacho(p)}
      <div class="pedido__actions">
        <button class="p-btn p-texto" data-action="eliminar" data-id="${escapar(p.id)}" title="Eliminar pedido"><svg class="ico"><use href="#a-tacho"/></svg>Eliminar</button>
        ${["aprobado", "pendiente"].includes(p.estado) ? `<button class="p-btn p-sec" data-action="ajustar-monto" data-id="${escapar(p.id)}" title="Cambiar lo que se cobró (cupón olvidado, descuento a mano)"><svg class="ico"><use href="#a-editar"/></svg>Ajustar monto</button>` : ""}
        ${p.estado === "aprobado" && pagableConTransferencia(p) ? `<button class="p-btn p-sec" data-action="aplicar-transferencia" data-id="${escapar(p.id)}" title="Si lo pagó por transferencia: aplica el 10% OFF"><svg class="ico"><use href="#a-billete"/></svg>Pagó por transferencia</button>` : ""}
        ${cancelable ? `<button class="p-btn p-peligro" data-action="cancelar" title="Cancelar este pedido ya cobrado: revierte puntos, cupón y stock"><svg class="ico"><use href="#a-ban"/></svg>Cancelar</button>` : ""}
        ${p.cliente_email && p.estado !== "cancelado" ? `<button class="p-btn p-sec" data-action="mail" data-id="${escapar(p.id)}" title="Enviar confirmación por mail"><svg class="ico"><use href="#a-mail"/></svg>${p.confirmacion_enviada ? "Reenviar" : "Confirmación"}</button>` : ""}
        ${aprobable ? `<button class="p-btn p-peligro" data-action="rechazar" data-id="${escapar(p.id)}"><svg class="ico"><use href="#a-ban"/></svg>Rechazar</button>
        <button class="p-btn p-pri" data-action="aprobar" data-id="${escapar(p.id)}"><svg class="ico"><use href="#a-check"/></svg>Marcar cobrado</button>` : ""}
      </div>
      ${cancelable ? panelCancelar(p) : ""}
    </article>`;
}

// Pedidos viejos abiertos desde el buscador rápido: no están entre los 200 de
// la lista y no se suman a ella (cambiarían los conteos por etapa).
const pedidosExtra = new Map();
function buscarPedido(id) {
  return (pedidosBusqueda || []).find((p) => p.id === id) || pedidosCache.find((p) => p.id === id) || pedidosExtra.get(id);
}

function abrirDetalle(id) {
  pedidoAbierto = id;
  renderDetalle();
  document.body.classList.add("sin-scroll");
  document.querySelectorAll("#pedidos .fp").forEach((f) => f.classList.toggle("fp--abierto", f.dataset.abrir === id));
  const cerrar = $("#pedido-detalle .detalle__cerrar");
  if (cerrar) cerrar.focus();
}

function cerrarDetalle() {
  pedidoAbierto = null;
  $("#pedido-detalle").hidden = true;
  document.body.classList.remove("sin-scroll");
  document.querySelectorAll("#pedidos .fp--abierto").forEach((f) => f.classList.remove("fp--abierto"));
  if (listaDesactualizada && !panelOcupado()) ponerListaAlDia();
}

function renderDetalle() {
  if (!pedidoAbierto) return;
  const p = buscarPedido(pedidoAbierto);
  if (!p) return cerrarDetalle(); // lo eliminaron
  // El próximo paso arriba de todo, grande; abajo, el pedido completo
  $("#pedido-detalle-cuerpo").innerHTML = `<div class="detalle__accion">${accionPrincipal(p, etapaDe(p))}</div>${tarjetaPedido(p)}`;
  $("#pedido-detalle").hidden = false;
}

async function cargarPedidos() {
  if (!pedidosCache.length) esqueletoSiVacio("#pedidos", 5);
  try {
    // Los costos (para la contribución marginal) se traen en paralelo y no
    // frenan la carga si fallan: la contribución simplemente queda sin costo.
    const [{ pedidos }] = await Promise.all([api("/api/admin-pedidos"), cargarCostosInsights()]);
    pedidosCache = pedidos;
    pedidosListos = true;
    listaDesactualizada = false;
    renderPedidos();
    renderInsights();
    renderInicio();
    mensaje("#panel-message", "");
    if (busqueda) await buscarPedidos(); // una acción no tiene que borrar la búsqueda
  } catch (err) {
    mensaje("#panel-message", `⚠️ ${err.message}`);
  }
}

// ===== Pedidos nuevos sin recargar =====
// Con el panel abierto y a la vista, cada minuto se fija si entró algo. No
// repinta debajo del dedo: con un detalle, un diálogo o el pedido manual
// abiertos solo avisa, y la lista se pone al día al cerrarlos.
const REVISAR_CADA = 60 * 1000;
const TITULO_PANEL = document.title;
let revisionTimer = null;
let ultimaRevision = 0;
let pedidosSinVer = 0;
let listaDesactualizada = false;
let pedidosListos = false; // hasta la primera carga, todo parecería "nuevo"

// Lo que es trabajo: ni carritos de Mercado Pago sin pagar ni cancelados
const esTrabajo = (p) => !["carrito", "cerrado"].includes(etapaDe(p));

function actualizarTituloPestana() {
  document.title = pedidosSinVer ? `(${pedidosSinVer}) ${TITULO_PANEL}` : TITULO_PANEL;
}

function marcarPedidosVistos() {
  pedidosSinVer = 0;
  actualizarTituloPestana();
}

const panelOcupado = () => Boolean(pedidoAbierto || document.querySelector("dialog[open]") || !$("#pedido-manual").hidden);

function ponerListaAlDia() {
  listaDesactualizada = false;
  renderPedidos();
  renderInicio();
}

async function revisarPedidosNuevos() {
  if (!pedidosListos || document.hidden || $("#panel").hidden) return;
  if (Date.now() - ultimaRevision < 20 * 1000) return; // al volver a la pestaña, no de a ráfagas
  ultimaRevision = Date.now();
  try {
    const { pedidos } = await api("/api/admin-pedidos");
    const antes = new Map(pedidosCache.map((p) => [p.id, p]));
    // Nuevo = no estaba, o era un carrito y ahora está cobrado
    const nuevos = pedidos.filter((p) => esTrabajo(p) && !(antes.has(p.id) && esTrabajo(antes.get(p.id))));
    if (!nuevos.length) return;
    pedidosCache = pedidos;
    if (panelOcupado()) listaDesactualizada = true;
    else ponerListaAlDia();
    if (destinoActual !== "pedidos" || document.hidden) {
      pedidosSinVer += nuevos.length;
      actualizarTituloPestana();
    }
    const p = nuevos[0];
    const quien = (p.envio && p.envio.nombre) || p.cliente_email || "";
    avisar(nuevos.length === 1
      ? `Pedido nuevo ${numeroDe(p)}${quien ? ` · ${quien}` : ""} · ${formato.format(p.total || 0)}`
      : `Entraron ${nuevos.length} pedidos nuevos`, {
      tipo: "info",
      duracion: 15000,
      accion: { texto: "Ver", fn: () => verPedidosNuevos(nuevos) },
    });
  } catch {
    // Sin conexión o la base no respondió: se vuelve a intentar en un minuto
  }
}

function verPedidosNuevos(nuevos) {
  const etapas = new Set(nuevos.map(etapaDe));
  etapaPedidos = etapas.size === 1 ? [...etapas][0] : "todos";
  filtroCanal = "todos";
  $("#filtro-canal").value = "todos";
  if (nuevos.length === 1) cerrarDetalle();
  irA("pedidos");
  ponerListaAlDia();
  if (nuevos.length === 1) abrirDetalle(nuevos[0].id);
}

function empezarRevisionPedidos() {
  if (revisionTimer) return;
  revisionTimer = setInterval(revisarPedidosNuevos, REVISAR_CADA);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarPedidosNuevos(); });
}

// ===== Lista para preparar =====
// Todo lo que está "Por preparar" en una hoja: cuánto de cada café sale en
// total y, abajo, pedido por pedido para ir tildando. Se puede imprimir.
function nombreSinPresentacion(nombre) {
  return String(nombre || "—").replace(/\s[-·]\s[^-·]+$/, "");
}
function presentacionDeItem(nombre) {
  const m = String(nombre || "").match(/\s[-·]\s([^-·]+)$/);
  return m ? m[1].trim() : "";
}
// Unidades reales de una línea (un pack x5 son 5). Los pedidos guardan
// `unidades`; si falta, se deduce del nombre de la presentación ("Pack x5").
function unidadesDeItem(it) {
  if (Number(it.unidades) > 0) return Number(it.unidades);
  const qty = Number(it.qty) || 0;
  const pack = presentacionDeItem(it.nombre).match(/x\s*(\d+)/i);
  return pack ? qty * Number(pack[1]) : qty;
}

function datosParaPreparar() {
  const pedidos = pedidosCache
    .filter((p) => etapaDe(p) === "por_preparar")
    .sort((a, b) => new Date(a.creado) - new Date(b.creado));
  const porProducto = new Map();
  for (const p of pedidos) {
    for (const it of p.items || []) {
      const clave = it.producto_id || nombreSinPresentacion(it.nombre);
      if (!porProducto.has(clave)) porProducto.set(clave, { nombre: nombreSinPresentacion(it.nombre), unidades: 0, detalle: new Map() });
      const fila = porProducto.get(clave);
      const qty = Number(it.qty) || 0;
      fila.unidades += unidadesDeItem(it);
      const pres = presentacionDeItem(it.nombre) || "Unidad";
      fila.detalle.set(pres, (fila.detalle.get(pres) || 0) + qty);
    }
  }
  const productos = [...porProducto.values()].sort((a, b) => b.unidades - a.unidades || a.nombre.localeCompare(b.nombre));
  return { pedidos, productos, unidades: productos.reduce((t, x) => t + x.unidades, 0) };
}

function abrirListaPreparar() {
  const { pedidos, productos, unidades } = datosParaPreparar();
  let dlg = $("#preparar-dialogo");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "preparar-dialogo";
    dlg.className = "dlg preparar";
    document.body.appendChild(dlg);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-preparar-cerrar]")) return dlg.close();
      if (e.target.closest("[data-preparar-imprimir]")) window.print();
    });
  }
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  dlg.innerHTML = `<div class="preparar__cuerpo">
      <div class="preparar__cabeza">
        <div>
          <h3 class="dlg__titulo">Lista para preparar</h3>
          <p class="dlg__texto">${escapar(fecha)} · ${pedidos.length} pedido${pedidos.length === 1 ? "" : "s"} · ${unidades} unidad${unidades === 1 ? "" : "es"}</p>
        </div>
        <button type="button" class="detalle__cerrar preparar__x" data-preparar-cerrar aria-label="Cerrar">✕</button>
      </div>
      ${pedidos.length ? `
      <h4 class="preparar__sub">En total</h4>
      <table class="preparar__tabla">
        <thead><tr><th>Producto</th><th>Presentación</th><th class="num">Unidades</th></tr></thead>
        <tbody>${productos.map((x) => `<tr>
          <td>${escapar(x.nombre)}</td>
          <td>${[...x.detalle].map(([pres, n]) => `${n}× ${escapar(pres)}`).join(" + ")}</td>
          <td class="num"><strong>${x.unidades}</strong></td>
        </tr>`).join("")}</tbody>
      </table>
      <h4 class="preparar__sub">Pedido por pedido</h4>
      <ol class="preparar__pedidos">${pedidos.map((p) => `<li>
          <label>
            <input type="checkbox">
            <span class="preparar__pedido">
              <strong>${escapar(numeroDe(p))} · ${escapar((p.envio && p.envio.nombre) || p.cliente_email || "Sin nombre")}</strong>
              <small>${escapar(resumenEntrega(p).replace(/^\S+\s/, ""))}${direccionDe(p) ? ` — ${escapar(direccionDe(p))}` : ""}</small>
              <span>${(p.items || []).map((it) => `${escapar(it.qty)}× ${escapar(it.nombre)}`).join(" · ")}</span>
            </span>
          </label>
        </li>`).join("")}</ol>` : estadoVacio({ icono: "a-check", titulo: "Nada por preparar", texto: "Cuando entre un pedido cobrado, aparece acá." })}
      <div class="preparar__acciones">
        <button type="button" class="p-btn p-sec" data-preparar-cerrar>Cerrar</button>
        ${pedidos.length ? `<button type="button" class="p-btn p-pri" data-preparar-imprimir><svg class="ico"><use href="#a-imprimir"/></svg>Imprimir</button>` : ""}
      </div>
    </div>`;
  dlg.showModal();
}

// ===== Búsqueda de pedidos (por email o número) =====
// Va contra la base: buscar entre los 200 que ya están en pantalla serviría de
// poco, porque el pedido que se busca suele ser viejo.
async function buscarPedidos() {
  const texto = busqueda.trim();
  $("#buscar-limpiar").hidden = !texto;

  if (!texto) {
    pedidosBusqueda = null;
    renderPedidos();
    mensaje("#panel-message", "");
    return;
  }

  mensaje("#panel-message", "Buscando…");
  try {
    const { pedidos } = await api(`/api/admin-pedidos?q=${encodeURIComponent(texto)}`);
    pedidosBusqueda = pedidos;
    renderPedidos();
    mensaje("#panel-message", pedidos.length
      ? `${pedidos.length} pedido${pedidos.length === 1 ? "" : "s"} para “${texto}”`
      : `Sin resultados para “${texto}”`, pedidos.length > 0);
  } catch (err) {
    mensaje("#panel-message", `⚠️ ${err.message}`);
  }
}

let buscarTimer = null;
$("#buscar-pedido").addEventListener("input", (e) => {
  busqueda = e.target.value;
  clearTimeout(buscarTimer);
  buscarTimer = setTimeout(buscarPedidos, 350);
});

// Enter busca ya, sin esperar el debounce; Escape limpia
$("#buscar-pedido").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { clearTimeout(buscarTimer); buscarPedidos(); }
  if (e.key === "Escape") $("#buscar-limpiar").click();
});

$("#buscar-limpiar").addEventListener("click", () => {
  $("#buscar-pedido").value = "";
  busqueda = "";
  clearTimeout(buscarTimer);
  buscarPedidos();
  $("#buscar-pedido").focus();
});

// ===== Insights: su propio conjunto de pedidos =====
// La lista de Pedidos trae 200 (rápida de abrir). Insights necesita más: con
// un rango largo, calcular sobre 200 daba un número incompleto sin avisar.
// Se cargan hasta 2000 al entrar a la pestaña, una sola vez.
const LIMITE_INSIGHTS = 2000;
let pedidosInsights = null;   // null = todavía no se cargaron
let insightsTruncado = false; // hay más pedidos de los que entraron

// Sobre qué pedidos calcula Insights (hasta que carguen los suyos, los 200
// de la lista: es mejor mostrar algo que una pantalla vacía).
function pedidosParaInsights() {
  return pedidosInsights || pedidosCache;
}

// Contadores diarios (visitas por fuente, carritos vencidos y recuperados).
// null = todavía no cargaron; { falta } = falta la migración.
let metricasDia = null;
async function cargarMetricas() {
  try {
    const data = await api("/api/admin-metricas");
    metricasDia = { filas: data.metricas || [], falta: data.falta || null };
  } catch (err) {
    metricasDia = { filas: [], falta: null, error: err.message };
  }
}

async function cargarPedidosInsights({ forzar = false } = {}) {
  if (pedidosInsights && !forzar) return;
  try {
    const [data] = await Promise.all([api(`/api/admin-pedidos?limite=${LIMITE_INSIGHTS}`), cargarMetricas()]);
    pedidosInsights = data.pedidos;
    insightsTruncado = !!data.truncado;
    renderInsights();
  } catch (err) {
    mensaje("#panel-message", `⚠️ ${err.message}`);
  }
}

// ===== Insights =====
// Sale de los pedidos que ya carga la pestaña Pedidos, más los costos por
// producto (admin-precios) para la contribución marginal. "Pendientes" es lo
// más parecido a un carrito en curso, porque el carrito no toca el backend.

// Costos por producto para la contribución marginal. café: costo por drip bag y
// por pack (ya con insumos); simple: costo por unidad. Más el origen (para el
// rendimiento por lote). Se cargan una vez, junto con los pedidos.
let costosPorProducto = null;
// Comisiones de Mercado Pago de la config: el promedio general y el % de cada
// método de pago (el pedido guarda con cuál se pagó en `mp_metodo`).
let cfgComisionMp = { comisionMp: 0, comisionMpMetodos: {} };
async function cargarCostosInsights() {
  try {
    const { productos, cfg } = await api("/api/admin-precios");
    cfgComisionMp = {
      comisionMp: cfg && Number(cfg.comisionMp) > 0 ? Number(cfg.comisionMp) : 0,
      comisionMpMetodos: (cfg && cfg.comisionMpMetodos) || {},
    };
    costosPorProducto = {};
    for (const p of productos) {
      costosPorProducto[p.id] = {
        costoUnidad: p.tipo === "simple" ? (p.costo != null ? p.costo : null) : (p.costoUnidad != null ? p.costoUnidad : null),
        costoPack: p.tipo === "simple" ? null : (p.costoPack != null ? p.costoPack : null),
        origen: p.origen || null,
      };
    }
  } catch {
    costosPorProducto = costosPorProducto || {};
  }
}

// ¿Hay alguna comisión de MP cargada? (el promedio o la de algún método)
function hayComisionMp() {
  const m = cfgComisionMp.comisionMpMetodos || {};
  return cfgComisionMp.comisionMp > 0 || Object.keys(m).some((k) => Number(m[k]) > 0);
}

// Contribución marginal de un pedido cobrado: ingreso de productos (total menos
// envío, que es un pass-through al correo) menos el costo de los productos.
// `revSinCosto` = facturación de líneas sin costo cargado (ese margen queda
// inflado, porque cuenta como si no costara nada).
//
// Cada línea guarda `costo_linea`: lo que costó el día de la venta. Los pedidos
// anteriores a ese cambio no lo tienen y caen en los costos de HOY — su margen
// se mueve si cambian los costos, pero es lo único que se puede reconstruir.
function contribucionPedido(p) {
  const costos = costosPorProducto || {};
  let costo = 0, revSinCosto = 0;
  for (const it of p.items || []) {
    const c = costos[it.producto_id];
    const unidades = unidadesDeItem(it);
    const qty = Number(it.qty) || 0;
    const rev = (Number(it.precio_unitario) || 0) * qty;
    const esPack = qty > 0 && unidades / qty > 1;
    let lc = it.costo_linea != null ? Number(it.costo_linea) : null;
    if (lc == null && c) {
      if (esPack && c.costoPack != null) lc = c.costoPack * qty;
      else if (c.costoUnidad != null) lc = c.costoUnidad * unidades;
    }
    if (lc != null) costo += lc;
    else revSinCosto += rev;
  }
  const ingresoProducto = (Number(p.total) || 0) - (Number(p.envio_costo) || 0);
  // Comisión de Mercado Pago: solo los pedidos cobrados por ese medio, con el %
  // del método con que se pagó (o el promedio si no se sabe). Ver motor.js.
  const comision = comisionMpDe(p, cfgComisionMp);
  return { margen: ingresoProducto - costo - comision, revSinCosto, costo, comision, ingresoProducto };
}

// Costo y ganancia de un pedido, en pesos, para la lista y el detalle. El
// envío no cuenta (se le paga al correo). Null si no hay costos cargados.
function costoYGanancia(p) {
  if (!costosPorProducto && !(p.items || []).some((it) => it.costo_linea != null)) return null;
  const r = contribucionPedido(p);
  const pct = r.ingresoProducto > 0 ? Math.round((r.margen / r.ingresoProducto) * 100) : null;
  return { ...r, pct, incompleto: r.revSinCosto > 0 };
}

function bloqueGanancia(p) {
  const g = costoYGanancia(p);
  if (!g) return "";
  return `<div class="ganancia${g.margen < 0 ? " ganancia--negativa" : ""}">
      <div><small>Costo</small><strong>${formato.format(Math.round(g.costo + g.comision))}</strong>
        ${g.comision > 0 ? `<span>incluye ${formato.format(Math.round(g.comision))} de comisión de Mercado Pago</span>` : ""}</div>
      <div><small>Ganancia</small><strong>${formato.format(Math.round(g.margen))}</strong>${g.pct != null ? `<span>${g.pct}% de lo cobrado en productos</span>` : ""}</div>
      ${g.incompleto ? `<p class="ganancia__aviso">⚠️ Hay productos sin costo cargado: la ganancia real es menor.</p>` : ""}
    </div>`;
}

function calcularInsights(pedidos) {
  const aprobados = pedidos.filter((p) => p.estado === "aprobado");
  const pendientes = pedidos.filter((p) => p.estado === "pendiente");
  const rechazados = pedidos.filter((p) => p.estado === "rechazado");
  const facturacion = aprobados.reduce((t, p) => t + (Number(p.total) || 0), 0);
  const ticketPromedio = aprobados.length ? facturacion / aprobados.length : 0;
  const conCupon = pedidos.filter((p) => p.cupon);
  const descuentoTotal = conCupon.reduce((t, p) => t + (Number(p.descuento_cupon) || 0), 0);

  // Contribución marginal total y facturación sin costo conocido
  let contribucion = 0, revSinCosto = 0;
  for (const p of aprobados) {
    const r = contribucionPedido(p);
    contribucion += r.margen;
    revSinCosto += r.revSinCosto;
  }

  const porCanal = {};
  for (const p of pedidos) {
    const canal = p.origen || "otro";
    porCanal[canal] = (porCanal[canal] || 0) + 1;
  }

  // Ranking por café, con todas sus presentaciones juntas (antes "Andino -
  // Unidad" y "Andino - Pack x5" iban separados): unidades reales (un pack x5
  // suma 5) y lo que facturó. Solo pedidos cobrados.
  const porProducto = {};
  for (const p of aprobados) {
    for (const it of p.items || []) {
      const clave = it.producto_id || nombreSinPresentacion(it.nombre);
      if (!porProducto[clave]) porProducto[clave] = { nombre: nombreSinPresentacion(it.nombre), unidades: 0, revenue: 0 };
      porProducto[clave].unidades += unidadesDeItem(it);
      porProducto[clave].revenue += (Number(it.precio_unitario) || 0) * (Number(it.qty) || 0);
    }
  }
  const unidadesVendidas = Object.values(porProducto).reduce((t, x) => t + x.unidades, 0);
  const topProductos = Object.values(porProducto)
    .sort((a, b) => b.unidades - a.unidades || b.revenue - a.revenue)
    .slice(0, 8)
    .map((x) => ({ ...x, parte: unidadesVendidas ? Math.round((x.unidades / unidadesVendidas) * 100) : 0 }));

  // Tasa de recompra: clientes (por email) con 2+ compras cobradas ÷ total
  const comprasPorEmail = {};
  for (const p of aprobados) {
    const email = (p.cliente_email || "").trim().toLowerCase();
    if (email) comprasPorEmail[email] = (comprasPorEmail[email] || 0) + 1;
  }
  const clientes = Object.keys(comprasPorEmail).length;
  const repiten = Object.values(comprasPorEmail).filter((n) => n >= 2).length;
  const tasaRecompra = clientes ? Math.round((repiten / clientes) * 100) : null;

  // Rendimiento por origen/lote: unidades y facturación (solo cafés con origen)
  const costos = costosPorProducto || {};
  const porOrigen = {};
  for (const p of aprobados) {
    for (const it of p.items || []) {
      const origen = costos[it.producto_id] && costos[it.producto_id].origen;
      if (!origen) continue;
      if (!porOrigen[origen]) porOrigen[origen] = { unidades: 0, revenue: 0 };
      porOrigen[origen].unidades += unidadesDeItem(it);
      porOrigen[origen].revenue += (Number(it.precio_unitario) || 0) * (Number(it.qty) || 0);
    }
  }
  const rendimientoOrigen = Object.entries(porOrigen)
    .map(([origen, v]) => ({ origen, ...v }))
    .sort((a, b) => b.unidades - a.unidades);

  // Cómo pagan, en todos los canales: pedidos, facturación y comisión por medio
  // de pago. Los de Mercado Pago se abren por método (el que informa MP); los
  // de WhatsApp son transferencia/depósito y no pagan comisión. Los de MP sin
  // método guardado van juntos en "sin_dato", con la comisión promedio.
  const porMedio = {};
  let comisionMpTotal = 0, facturacionMp = 0;
  for (const p of aprobados) {
    const clave = p.origen === "mercadopago" ? (p.mp_metodo || "sin_dato") : (p.origen || "otro");
    if (!porMedio[clave]) porMedio[clave] = { clave, pedidos: 0, facturacion: 0, comision: 0 };
    const total = Number(p.total) || 0;
    const comision = comisionMpDe(p, cfgComisionMp);
    porMedio[clave].pedidos++;
    porMedio[clave].facturacion += total;
    porMedio[clave].comision += comision;
    comisionMpTotal += comision;
    if (p.origen === "mercadopago") facturacionMp += total;
  }
  const metodosPago = Object.values(porMedio).sort((a, b) => b.facturacion - a.facturacion);

  return {
    aprobados, pendientes, rechazados, facturacion, contribucion, revSinCosto,
    ticketPromedio, conCupon, descuentoTotal, porCanal, topProductos,
    tasaRecompra, clientes, repiten, rendimientoOrigen,
    metodosPago, comisionMpTotal, facturacionMp,
  };
}

// ===== Filtro de rango y granularidad =====
// El filtro achica el conjunto de Insights a un período; la serie de ventas se
// agrupa por semana o mes. Si el rango excede lo que se pudo cargar, el panel
// lo avisa (ver insightsTruncado) en vez de mostrar un total incompleto.
let insightsRango = "todo";        // todo | este-mes | 30-dias | este-anio
let insightsGranularidad = "mes";  // semana | mes (solo el gráfico de tendencia)

// Fecha desde la que empieza el rango (o null = sin límite)
function inicioDeRango(rango) {
  const ahora = new Date();
  if (rango === "este-mes") return new Date(ahora.getFullYear(), ahora.getMonth(), 1);
  if (rango === "30-dias") { const d = new Date(ahora); d.setDate(d.getDate() - 30); return d; }
  if (rango === "este-anio") return new Date(ahora.getFullYear(), 0, 1);
  return null;
}

function pedidosEnRango() {
  const desde = inicioDeRango(insightsRango);
  const todos = pedidosParaInsights();
  if (!desde) return todos;
  return todos.filter((p) => { const d = new Date(p.creado); return !isNaN(d) && d >= desde; });
}

// Pedidos del período inmediatamente anterior, del mismo largo que el elegido
// (para los deltas "vs período anterior"). Null en "Todo": no hay con qué comparar.
function pedidosPeriodoAnterior() {
  const desde = inicioDeRango(insightsRango);
  if (!desde) return null;
  const dur = Date.now() - desde.getTime();
  const desdePrev = new Date(desde.getTime() - dur);
  return pedidosParaInsights().filter((p) => {
    const d = new Date(p.creado);
    return !isNaN(d) && d >= desdePrev && d < desde;
  });
}

// Variación relativa (%). Null si no hay base para comparar.
function variacion(actual, anterior) {
  if (anterior == null || anterior === 0) return null;
  return Math.round(((actual - anterior) / Math.abs(anterior)) * 100);
}

// Chip de delta: ▲/▼ + valor. `positivoEsBueno=false` invierte el color (para
// métricas donde subir es malo). Vacío si no hay dato.
function chipDelta(valor, { sufijo = "%", positivoEsBueno = true } = {}) {
  if (valor == null) return "";
  const sube = valor >= 0;
  const bien = sube === positivoEsBueno;
  const flecha = sube ? "▲" : "▼";
  return `<span class="delta delta--${bien ? "bien" : "mal"}">${flecha} ${Math.abs(valor)}${sufijo}</span>`;
}

// Sparkline: mini SVG de tendencia (una línea, sin ejes) para el stat tile.
function sparkline(valores) {
  const v = valores.filter((x) => Number.isFinite(x));
  if (v.length < 2) return "";
  const w = 96, h = 28, pad = 3;
  const min = Math.min(...v), max = Math.max(...v);
  const rango = max - min || 1;
  const puntos = v.map((y, x) => {
    const px = pad + (x / (v.length - 1)) * (w - pad * 2);
    const py = pad + (1 - (y - min) / rango) * (h - pad * 2);
    return `${px.toFixed(1)},${py.toFixed(1)}`;
  });
  const ult = puntos[puntos.length - 1].split(",");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${puntos.join(" ")}" fill="none" stroke="var(--acento)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${ult[0]}" cy="${ult[1]}" r="2.6" fill="var(--acento)"/>
    </svg>`;
}

// Serie de un valor por semana (últimas N) para las sparklines, sobre toda la
// cache (la tendencia reciente no depende del filtro de rango).
function serieSparkline(valorFn, n = 12) {
  const aprobados = pedidosParaInsights().filter((p) => p.estado === "aprobado");
  const buckets = {};
  for (const p of aprobados) {
    const d = new Date(p.creado);
    if (isNaN(d)) continue;
    const clave = inicioSemana(d).toISOString().slice(0, 10);
    buckets[clave] = (buckets[clave] || 0) + valorFn(p);
  }
  return Object.entries(buckets).sort(([a], [b]) => a.localeCompare(b)).slice(-n).map(([, v]) => v);
}

// Lunes de la semana de una fecha (semana arranca lunes)
function inicioSemana(fecha) {
  const d = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

function etiquetaBucket(fecha, granularidad) {
  return granularidad === "semana"
    ? fecha.toLocaleDateString("es-AR", { day: "numeric", month: "short" })
    : fecha.toLocaleString("es-AR", { month: "short" });
}

// Serie agrupada por semana (últimas 8) o mes (últimos 6). `valorFn(pedido)`
// decide qué se suma en cada bucket: facturación (total) o contribución.
function serieAgrupada(aprobados, granularidad, valorFn) {
  const buckets = {};
  for (const p of aprobados) {
    const d = new Date(p.creado);
    if (isNaN(d)) continue;
    const inicio = granularidad === "semana" ? inicioSemana(d) : new Date(d.getFullYear(), d.getMonth(), 1);
    const clave = inicio.toISOString().slice(0, 10);
    if (!buckets[clave]) buckets[clave] = { total: 0, fecha: inicio };
    buckets[clave].total += valorFn(p);
  }
  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(granularidad === "semana" ? -8 : -6)
    .map(([clave, v]) => ({ clave, total: v.total, etiqueta: etiquetaBucket(v.fecha, granularidad) }));
}

// Serie por día de los últimos 14 (o desde el inicio del rango, si es más
// corto). A diferencia de semana/mes, incluye los días sin ventas: en barras
// diarias, saltearlos haría parecer seguidos días que no lo son.
function serieDiaria(aprobados, valorFn, dias = 14) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  let desde = new Date(hoy);
  desde.setDate(desde.getDate() - (dias - 1));
  const inicioRango = inicioDeRango(insightsRango);
  if (inicioRango && inicioRango > desde) {
    desde = new Date(inicioRango);
    desde.setHours(0, 0, 0, 0);
  }
  const buckets = new Map();
  for (const d = new Date(desde); d <= hoy; d.setDate(d.getDate() + 1)) buckets.set(diaLocal(d), { total: 0, fecha: new Date(d) });
  for (const p of aprobados) {
    const d = new Date(p.creado);
    if (isNaN(d)) continue;
    const b = buckets.get(diaLocal(d));
    if (b) b.total += valorFn(p);
  }
  return [...buckets].map(([clave, v]) => ({
    clave,
    total: v.total,
    etiqueta: v.fecha.toLocaleDateString("es-AR", { day: "numeric", month: "short" }),
    larga: v.fecha.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" }),
  }));
}

function renderInsights() {
  sincronizarFiltrosInsights();
  avisarVentanaIncompleta();
  const i = calcularInsights(pedidosEnRango());
  const anteriores = pedidosPeriodoAnterior();
  const prev = anteriores ? calcularInsights(anteriores) : null;

  renderPulso(i, prev);
  renderTendencia(i.aprobados);
  renderCaja(i);
  renderVisitas(i, prev);
  renderCarritos();
  renderClientes(i);
  renderOrigen(i.rendimientoOrigen);
  renderTopProductos(i.topProductos);
  renderCanal(i.porCanal);
  renderMetodosPago(i);
  renderOps(i);
}

// Si se llenó el tope de pedidos que se pueden traer, el cálculo deja afuera
// los más viejos: hay que decirlo, no mostrar un total incompleto como si
// fuera el definitivo. También avisa mientras Insights usa los 200 de la lista.
function avisarVentanaIncompleta() {
  const aviso = $("#stats-ventana");
  if (!aviso) return;
  const cargando = !pedidosInsights;
  const texto = insightsTruncado
    ? `⚠️ El cálculo toma los ${pedidosParaInsights().length} pedidos más recientes: si tu rango incluye pedidos anteriores, quedan afuera.`
    : cargando
      ? "Cargando el histórico completo…"
      : "";
  aviso.textContent = texto;
  aviso.hidden = !texto;
}

// ① Pulso: las 4 métricas que importan, con delta vs período anterior y una
// mini-tendencia. Reemplaza los dos hero gigantes y la fila plana de KPIs.
function renderPulso(i, prev) {
  const margenPct = i.facturacion > 0 ? Math.round((i.contribucion / i.facturacion) * 100) : null;
  const dFact = prev ? variacion(i.facturacion, prev.facturacion) : null;
  const dCM = prev ? variacion(i.contribucion, prev.contribucion) : null;
  const dPed = prev ? i.aprobados.length - prev.aprobados.length : null;
  const dRec = prev && i.tasaRecompra != null && prev.tasaRecompra != null ? i.tasaRecompra - prev.tasaRecompra : null;

  const tile = (label, valor, delta, nota, spark, destacado) => `
    <div class="pulso__tile${destacado ? " pulso__tile--destacado" : ""}">
      <span class="pulso__label">${label}</span>
      <div class="pulso__fila"><strong class="pulso__valor">${valor}</strong>${delta}</div>
      <div class="pulso__pie">${nota ? `<span class="pulso__nota">${nota}</span>` : "<span></span>"}${spark || ""}</div>
    </div>`;

  $("#pulso").innerHTML =
    tile("Facturación", formato.format(i.facturacion), chipDelta(dFact),
      `${i.aprobados.length} pedido${i.aprobados.length === 1 ? "" : "s"}`,
      sparkline(serieSparkline((p) => Number(p.total) || 0))) +
    tile("Contribución marginal", formato.format(Math.round(i.contribucion)), chipDelta(dCM),
      margenPct != null ? `${margenPct}% de margen${i.revSinCosto > 0 ? " · faltan costos" : ""}` : "",
      sparkline(serieSparkline((p) => contribucionPedido(p).margen))) +
    tile("Recompra", i.tasaRecompra != null ? i.tasaRecompra + "%" : "—", chipDelta(dRec, { sufijo: " pts" }),
      `${i.repiten}/${i.clientes} cliente${i.clientes === 1 ? "" : "s"} volvieron`, "", true) +
    tile("Pedidos", String(i.aprobados.length), chipDelta(dPed, { sufijo: "" }),
      `ticket ${formato.format(Math.round(i.ticketPromedio))}`,
      sparkline(serieSparkline(() => 1)));
}

// ② Tendencia: un solo gráfico. Cada barra es la facturación, partida en
// contribución (verde) + costo/envío (gris). Una sola escala ($), sin doble eje.
function renderTendencia(aprobados) {
  const g = insightsGranularidad;
  const serie = (valorFn) => (g === "dia" ? serieDiaria(aprobados, valorFn) : serieAgrupada(aprobados, g, valorFn));
  const fact = serie((p) => Number(p.total) || 0);
  const cmPorClave = {};
  for (const s of serie((p) => contribucionPedido(p).margen)) cmPorClave[s.clave] = s.total;
  const max = Math.max(...fact.map((s) => s.total), 0) || 1;
  const H = 150; // alto del área de barras (px)
  const totalVisible = fact.reduce((t, s) => t + s.total, 0);
  const resumen = g === "dia"
    ? `${fact.length} días: ${formato.format(Math.round(totalVisible))}`
    : `${fact.length} ${g === "semana" ? "semanas" : "meses"} con ventas: ${formato.format(Math.round(totalVisible))}`;
  const cuerpo = !fact.length || !totalVisible
    ? `<div class="vacio">Sin ventas en este período.</div>`
    : `<div class="cols${g === "dia" ? " cols--dia" : ""}">` + fact.map((s) => {
        const facturacion = s.total;
        const margen = Math.max(0, cmPorClave[s.clave] || 0);
        const costo = Math.max(0, facturacion - margen);
        const lectura = `${s.larga || s.etiqueta}: ${facturacion ? `${formato.format(Math.round(facturacion))} de facturación · ${formato.format(Math.round(cmPorClave[s.clave] || 0))} de contribución` : "sin ventas"}`;
        return `<div class="cols__col" tabindex="0" data-lectura="${escapar(lectura)}" title="${escapar(lectura)}">
            <span class="cols__valor">${formato.format(Math.round(facturacion))}</span>
            <div class="cols__stack">
              <div class="cols__seg cols__seg--costo" style="height:${((costo / max) * H).toFixed(1)}px"></div>
              <div class="cols__seg cols__seg--margen" style="height:${((margen / max) * H).toFixed(1)}px"></div>
            </div>
            <span class="cols__mes">${escapar(s.etiqueta)}</span>
          </div>`;
      }).join("") + `</div>`;
  $("#tendencia").innerHTML = `
    <div class="stats-panel__head">
      <div>
        <h3 class="stats-panel__titulo">Facturación y margen en el tiempo</h3>
        <p class="stats-panel__sub">Cada barra es la facturación; el verde es la contribución${hayComisionMp() ? " (neta de la comisión de Mercado Pago)" : ""}</p>
      </div>
      <div class="stats-toggle" id="tendencia-toggle">
        <button data-gran="dia" class="${g === "dia" ? "activo" : ""}">Día</button>
        <button data-gran="semana" class="${g === "semana" ? "activo" : ""}">Semana</button>
        <button data-gran="mes" class="${g === "mes" ? "activo" : ""}">Mes</button>
      </div>
    </div>
    <div class="leyenda">
      <span class="leyenda__item"><i class="leyenda__sw leyenda__sw--margen"></i>Contribución</span>
      <span class="leyenda__item"><i class="leyenda__sw leyenda__sw--costo"></i>Costo / envío</span>
    </div>` + cuerpo + (totalVisible
      ? `<p class="tendencia__lectura" id="tendencia-lectura" data-resumen="${escapar(resumen)}" aria-live="polite">${escapar(resumen)}</p>`
      : "");
}

// ===== Visitas y carritos (contadores diarios de metricas_dia) =====
const FUENTES_VISITA = {
  directo: "Directo", instagram: "Instagram", facebook: "Facebook", google: "Google",
  whatsapp: "WhatsApp", mail: "Mails", otros: "Otros sitios",
};
const ORIGENES_WEB = ["mercadopago", "whatsapp", "modo"]; // pedidos hechos en la tienda (no cargados a mano)

// Fecha local "AAAA-MM-DD" (las métricas se guardan por día de Argentina)
function diaLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Suma de una métrica entre dos fechas (Date o null = sin límite; hasta excluido)
function sumaMetrica(clave, desde, hasta) {
  if (!metricasDia) return 0;
  const d = desde ? diaLocal(desde) : null, h = hasta ? diaLocal(hasta) : null;
  return metricasDia.filas.reduce((t, f) =>
    f.clave === clave && (!d || f.fecha >= d) && (!h || f.fecha < h) ? t + Number(f.valor || 0) : t, 0);
}

// Rango actual y anterior como fechas (para las métricas, que no son pedidos)
function rangoFechas() {
  const desde = inicioDeRango(insightsRango);
  if (!desde) return { desde: null, prevDesde: null };
  return { desde, prevDesde: new Date(desde.getTime() - (Date.now() - desde.getTime())) };
}

function renderVisitas(i, prev) {
  const caja = $("#stats-visitas");
  if (!caja) return;
  const titulo = `<h3 class="stats-panel__titulo">Visitas</h3>`;
  if (!metricasDia) { caja.innerHTML = titulo + `<div class="vacio">Cargando…</div>`; return; }
  if (metricasDia.falta) {
    caja.innerHTML = titulo + `<div class="vacio">Para contar visitas falta correr <b>supabase/${escapar(metricasDia.falta)}</b> en Supabase.</div>`;
    return;
  }
  const { desde, prevDesde } = rangoFechas();
  const visitas = sumaMetrica("visitas", desde, null);
  const visitasPrev = desde ? sumaMetrica("visitas", prevDesde, desde) : null;
  if (!visitas && !metricasDia.filas.some((f) => f.clave === "visitas")) {
    caja.innerHTML = titulo + `<div class="vacio">Todavía no hay visitas registradas: se empiezan a contar desde que se publicó el contador.</div>`;
    return;
  }
  const web = i.aprobados.filter((p) => ORIGENES_WEB.includes(p.origen)).length;
  const conversion = visitas ? (web / visitas) * 100 : null;
  const prevWeb = prev ? prev.aprobados.filter((p) => ORIGENES_WEB.includes(p.origen)).length : null;
  const convPrev = visitasPrev ? (prevWeb / visitasPrev) * 100 : null;

  // Visitas por día, últimos 30 días (para la mini tendencia)
  const serie = [];
  for (let n = 29; n >= 0; n--) {
    const d = new Date(); d.setDate(d.getDate() - n);
    const clave = diaLocal(d);
    serie.push(metricasDia.filas.filter((f) => f.clave === "visitas" && f.fecha === clave).reduce((t, f) => t + Number(f.valor), 0));
  }

  const fuentes = Object.keys(FUENTES_VISITA)
    .map((f) => ({ f, n: sumaMetrica(`visitas:${f}`, desde, null) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...fuentes.map((x) => x.n));
  const ranking = fuentes.length
    ? `<div class="rank">` + fuentes.map(({ f, n }) => `<div class="rank__fila">
        <span class="rank__nombre">${escapar(FUENTES_VISITA[f])}</span>
        <span class="rank__valor">${n} · ${Math.round((n / visitas) * 100)}%</span>
        <div class="rank__track"><div class="rank__barra" style="width:${(n / max) * 100}%"></div></div>
      </div>`).join("") + `</div>`
    : "";

  caja.innerHTML = titulo +
    `<p class="stats-panel__sub">Una por sesión, contadas en la tienda (anónimas: sin IP ni cookies)</p>
     <div class="mini-kpis">
       <div class="mini-kpi"><span class="mini-kpi__label">Visitas</span>
         <strong class="mini-kpi__valor">${visitas.toLocaleString("es-AR")}</strong>${chipDelta(visitasPrev ? variacion(visitas, visitasPrev) : null)}</div>
       <div class="mini-kpi"><span class="mini-kpi__label">Conversión</span>
         <strong class="mini-kpi__valor">${conversion != null ? conversion.toFixed(1).replace(".", ",") + "%" : "—"}</strong>${chipDelta(conversion != null && convPrev != null ? Math.round((conversion - convPrev) * 10) / 10 : null, { sufijo: " pts" })}
         <span class="mini-kpi__nota">${web} compra${web === 1 ? "" : "s"} en la tienda</span></div>
       <div class="mini-kpi mini-kpi--spark"><span class="mini-kpi__label">Últimos 30 días</span>${sparkline(serie) || "<span class=\"mini-kpi__nota\">—</span>"}</div>
     </div>
     <p class="stats-panel__sub stats-panel__sub--seccion">De dónde vienen</p>` + ranking;
}

function renderCarritos() {
  const caja = $("#stats-carritos");
  if (!caja) return;
  // Ahora: pedidos empezados y no pagados (los cargados a mano no cuentan)
  const pendientes = pedidosParaInsights().filter((p) => p.estado === "pendiente" && ORIGENES_WEB.includes(p.origen));
  const enJuego = pendientes.reduce((t, p) => t + (Number(p.total) || 0), 0);
  const conRecordatorio = pendientes.filter((p) => p.recordatorio_enviado).length;

  // En el período: los que vencieron a las 48 h y cuántos de esos igual compraron
  const { desde } = rangoFechas();
  const hayMetricas = metricasDia && !metricasDia.falta;
  const vencidos = hayMetricas ? sumaMetrica("carritos_vencidos", desde, null) : 0;
  const monto = hayMetricas ? sumaMetrica("carritos_vencidos_monto", desde, null) : 0;
  const recuperados = hayMetricas ? sumaMetrica("carritos_recuperados", desde, null) : 0;

  const lista = pendientes.slice(0, 4).map((p) => {
    const horas = Math.max(0, Math.round((Date.now() - new Date(p.creado)) / 3600000));
    return `<div class="rank__fila">
      <span class="rank__nombre">${escapar(numeroDe(p))} · ${escapar(p.cliente_email || "sin email")}</span>
      <span class="rank__valor">${formato.format(Number(p.total) || 0)} · hace ${horas < 1 ? "menos de 1 h" : horas + " h"}${p.recordatorio_enviado ? " · ✉️" : ""}</span>
    </div>`;
  }).join("");

  caja.innerHTML =
    `<h3 class="stats-panel__titulo">Carritos pendientes</h3>
     <p class="stats-panel__sub">Pedidos empezados y no pagados. Se borran a las 48 h; antes, el cron les manda un recordatorio.</p>
     <div class="mini-kpis">
       <div class="mini-kpi"><span class="mini-kpi__label">Ahora</span>
         <strong class="mini-kpi__valor">${pendientes.length}</strong>
         <span class="mini-kpi__nota">${formato.format(enJuego)} en juego${pendientes.length ? ` · ${conRecordatorio} con recordatorio` : ""}</span></div>
       <div class="mini-kpi"><span class="mini-kpi__label">Vencidos en el período</span>
         <strong class="mini-kpi__valor">${hayMetricas ? vencidos : "—"}</strong>
         <span class="mini-kpi__nota">${hayMetricas ? `${formato.format(monto)} que no se cobraron` : "falta migracion-metricas.sql"}</span></div>
       <div class="mini-kpi"><span class="mini-kpi__label">Recuperados</span>
         <strong class="mini-kpi__valor">${hayMetricas && vencidos ? Math.round((recuperados / vencidos) * 100) + "%" : "—"}</strong>
         <span class="mini-kpi__nota">${hayMetricas ? `${recuperados} igual compraron después` : ""}</span></div>
     </div>
     ${lista ? `<p class="stats-panel__sub stats-panel__sub--seccion">Los últimos</p><div class="rank">${lista}</div>` : ""}`;
}

// Primera compra (fecha) por email en toda la cache: sirve para separar clientes
// nuevos de recurrentes.
function primeraCompraPorEmail() {
  const mapa = {};
  for (const p of pedidosParaInsights()) {
    if (p.estado !== "aprobado") continue;
    const email = (p.cliente_email || "").trim().toLowerCase();
    if (!email) continue;
    const d = new Date(p.creado);
    if (isNaN(d)) continue;
    if (!mapa[email] || d < mapa[email]) mapa[email] = d;
  }
  return mapa;
}

// ③ Clientes: nuevos vs recurrentes en el período (según su primera compra).
function renderClientes(i) {
  const primera = primeraCompraPorEmail();
  const desde = inicioDeRango(insightsRango);
  const vistos = new Set();
  let nuevos = 0, recurrentes = 0;
  for (const p of i.aprobados) {
    const email = (p.cliente_email || "").trim().toLowerCase();
    if (!email || vistos.has(email)) continue;
    vistos.add(email);
    if (!desde || (primera[email] && primera[email] >= desde)) nuevos++; else recurrentes++;
  }
  const total = nuevos + recurrentes;
  const cuerpo = !total
    ? `<div class="vacio">Sin clientes con email en este período.</div>`
    : `<div class="split">
         <div class="split__barra">
           <div class="split__parte split__parte--rec" style="width:${(recurrentes / total) * 100}%"></div>
           <div class="split__parte split__parte--nue" style="width:${(nuevos / total) * 100}%"></div>
         </div>
         <div class="split__leyenda">
           <span><i class="leyenda__sw leyenda__sw--margen"></i>Recurrentes <b>${recurrentes}</b></span>
           <span><i class="leyenda__sw leyenda__sw--costo"></i>Nuevos <b>${nuevos}</b></span>
         </div>
       </div>`;
  $("#stats-clientes").innerHTML =
    `<h3 class="stats-panel__titulo">Clientes</h3>
     <p class="stats-panel__sub">Nuevos vs recurrentes en el período · recompra ${i.tasaRecompra != null ? i.tasaRecompra + "%" : "—"}</p>` + cuerpo + bloqueRecompras(i, primera);
}

// Recompras: cada cuánto vuelven (sobre todo el histórico) y cuánto de lo
// facturado en el período viene de clientes que ya habían comprado antes.
function bloqueRecompras(i, primera) {
  const compras = {};
  for (const p of pedidosParaInsights()) {
    if (p.estado !== "aprobado") continue;
    const email = (p.cliente_email || "").trim().toLowerCase();
    const d = new Date(p.creado);
    if (!email || isNaN(d)) continue;
    (compras[email] = compras[email] || []).push(d);
  }
  const intervalos = [];
  let tresOMas = 0;
  for (const fechas of Object.values(compras)) {
    fechas.sort((a, b) => a - b);
    if (fechas.length >= 3) tresOMas++;
    for (let k = 1; k < fechas.length; k++) intervalos.push((fechas[k] - fechas[k - 1]) / 86400000);
  }
  const dias = intervalos.length ? Math.round(intervalos.reduce((t, x) => t + x, 0) / intervalos.length) : null;

  let deRecurrentes = 0;
  for (const p of i.aprobados) {
    const email = (p.cliente_email || "").trim().toLowerCase();
    const d = new Date(p.creado);
    if (email && primera[email] && d > primera[email]) deRecurrentes += Number(p.total) || 0;
  }
  const pct = i.facturacion > 0 ? Math.round((deRecurrentes / i.facturacion) * 100) : null;

  return `<div class="mini-kpis mini-kpis--borde">
      <div class="mini-kpi"><span class="mini-kpi__label">Vuelven cada</span>
        <strong class="mini-kpi__valor">${dias != null ? dias + " días" : "—"}</strong>
        <span class="mini-kpi__nota">${intervalos.length ? `promedio entre compras` : "todavía nadie repitió"}</span></div>
      <div class="mini-kpi"><span class="mini-kpi__label">Facturación de recompras</span>
        <strong class="mini-kpi__valor">${pct != null ? pct + "%" : "—"}</strong>
        <span class="mini-kpi__nota">${formato.format(Math.round(deRecurrentes))} en el período</span></div>
      <div class="mini-kpi"><span class="mini-kpi__label">Fieles</span>
        <strong class="mini-kpi__valor">${tresOMas}</strong>
        <span class="mini-kpi__nota">con 3 compras o más</span></div>
    </div>`;
}

// ④ Por canal, como ranking (dónde entran los pedidos)
function renderCanal(porCanal) {
  const canales = Object.entries(porCanal);
  const cuerpo = !canales.length
    ? `<div class="vacio">Todavía no hay pedidos.</div>`
    : (() => {
        const max = Math.max(...canales.map(([, n]) => n)) || 1;
        return `<div class="rank">` + canales.map(([canal, n]) => `<div class="rank__fila">
            <span class="rank__nombre"><span class="canal canal--${escapar(canal)}">${escapar(CANALES[canal] || canal)}</span></span>
            <span class="rank__valor">${n} pedido${n === 1 ? "" : "s"}</span>
            <div class="rank__track"><div class="rank__barra" style="width:${(n / max) * 100}%"></div></div>
          </div>`).join("") + `</div>`;
      })();
  $("#stats-canal").innerHTML =
    `<h3 class="stats-panel__titulo">Por canal</h3>
     <p class="stats-panel__sub">Pedidos por canal de compra</p>` + cuerpo;
}

// Nombre y aclaración de cada medio de pago del panel. Los métodos de MP salen
// de METODOS_MP; los otros canales cobran de otra forma (WhatsApp = transferencia).
function medioDePago(clave) {
  if (clave === "sin_dato") {
    return { etiqueta: "Sin dato", nota: "Pedidos de Mercado Pago anteriores al registro del método: se les aplica la comisión promedio", dudoso: true };
  }
  if (clave === "whatsapp") {
    return { etiqueta: "Transferencia", nota: "Pedidos coordinados por WhatsApp: transferencia o depósito, sin comisión" };
  }
  if (clave === "modo") return { etiqueta: "MODO", nota: "Pedidos cobrados con MODO" };
  const etiqueta = etiquetaMetodoMp(clave);
  if (!etiqueta) return { etiqueta: clave, nota: clave };
  // La etiqueta de "dinero en cuenta" ya dice Mercado Pago: no lo repetimos
  return { etiqueta, nota: etiqueta.includes("Mercado Pago") ? etiqueta : `Mercado Pago · ${etiqueta}` };
}

// Cómo pagan, en todos los canales, y qué comisión deja cada medio. Ranking por
// facturación; la comisión va al lado porque es la razón de ser del panel.
function renderMetodosPago(i) {
  const lista = i.metodosPago;
  const pctEfectivo = i.facturacionMp > 0 ? (i.comisionMpTotal / i.facturacionMp) * 100 : null;
  const cuerpo = !lista.length
    ? `<div class="vacio">Sin pedidos cobrados en este período.</div>`
    : (() => {
        const max = Math.max(...lista.map((m) => m.facturacion)) || 1;
        return `<div class="rank">` + lista.map((m) => {
          const { etiqueta, nota, dudoso } = medioDePago(m.clave);
          const pct = m.facturacion > 0 ? (m.comision / m.facturacion) * 100 : 0;
          return `<div class="rank__fila">
            <span class="rank__nombre" title="${escapar(nota)}">${escapar(etiqueta)}${dudoso ? " <span class=\"rank__aviso\">?</span>" : ""}</span>
            <span class="rank__valor">${m.pedidos} ped. · ${formato.format(Math.round(m.facturacion))}${m.comision > 0 ? ` · <b class="rank__costo">−${formato.format(Math.round(m.comision))}</b> (${pct.toFixed(1)}%)` : ""}</span>
            <div class="rank__track"><div class="rank__barra" style="width:${(m.facturacion / max) * 100}%"></div></div>
          </div>`;
        }).join("") + `</div>`;
      })();
  const sub = !lista.length || !hayComisionMp()
    ? "Pedidos cobrados por medio de pago (cargá las comisiones en Precios para ver cuánto se lleva Mercado Pago)"
    : `Comisión de Mercado Pago en el período <b>${formato.format(Math.round(i.comisionMpTotal))}</b> · ${pctEfectivo.toFixed(1)}% de lo cobrado por MP · la transferencia no paga comisión`;
  $("#stats-metodos").innerHTML =
    `<h3 class="stats-panel__titulo">Cómo pagan</h3>
     <p class="stats-panel__sub">${sub}</p>` + cuerpo;
}

// ⑤ Operación: consulta ocasional, compacta y al final.
function renderOps(i) {
  const item = (valor, label, nota, cls = "") => `
    <div class="ops__item${cls ? " " + cls : ""}">
      <strong class="ops__valor">${valor}</strong>
      <span class="ops__label">${label}${nota ? ` · ${nota}` : ""}</span>
    </div>`;
  $("#ops").innerHTML =
    item(i.pendientes.length, "Pendientes", '≈ "carritos" en curso', "ops__item--pendiente") +
    item(i.rechazados.length, "Rechazados", "", "ops__item--rechazado") +
    item(i.conCupon.length, "Cupones usados", `${formato.format(i.descuentoTotal)} en descuentos`);
}

// Ranking horizontal: la barra más larga fija la escala (100%); una sola serie,
// así que el color es el verde de marca y no hace falta leyenda.
function renderTopProductos(top) {
  const cuerpo = !top.length
    ? `<div class="vacio">Sin ventas cobradas todavía.</div>`
    : (() => {
        const max = Math.max(...top.map((p) => p.unidades)) || 1;
        return `<div class="rank">` + top.map((p, i) => `<div class="rank__fila" title="${escapar(p.nombre)}: ${p.unidades} unidades (${p.parte}% del total) · ${formato.format(Math.round(p.revenue))}">
            <span class="rank__nombre"><b class="rank__puesto">${i + 1}</b>${escapar(p.nombre)}</span>
            <span class="rank__valor">${p.unidades} u. <small>· ${formato.format(Math.round(p.revenue))}</small></span>
            <div class="rank__track"><div class="rank__barra" style="width:${(p.unidades / max) * 100}%"></div></div>
          </div>`).join("") + `</div>`;
      })();
  $("#stats-top-productos").innerHTML =
    `<h3 class="stats-panel__titulo">Más vendidos</h3>
     <p class="stats-panel__sub">Por café, en unidades (un pack x5 suma 5) y lo que facturó</p>` + cuerpo;
}

// Rendimiento por origen/lote: ranking horizontal por unidades, con la
// facturación al lado (una sola serie → verde de marca).
function renderOrigen(lista) {
  const cuerpo = !lista.length
    ? `<div class="vacio">Sin ventas con origen cargado.</div>`
    : (() => {
        const max = Math.max(...lista.map((o) => o.unidades)) || 1;
        return `<div class="rank">` + lista.map((o) => `<div class="rank__fila">
            <span class="rank__nombre" title="${escapar(o.origen)}">${escapar(o.origen)}</span>
            <span class="rank__valor">${o.unidades} u. · ${formato.format(Math.round(o.revenue))}</span>
            <div class="rank__track"><div class="rank__barra" style="width:${(o.unidades / max) * 100}%"></div></div>
          </div>`).join("") + `</div>`;
      })();
  $("#stats-origen").innerHTML =
    `<h3 class="stats-panel__titulo">Rendimiento por origen</h3>
     <p class="stats-panel__sub">Unidades y facturación por lote/origen (cafés)</p>` + cuerpo;
}

// Marca el preset de rango activo (los botones son estáticos en el HTML)
function sincronizarFiltrosInsights() {
  $("#stats-filtros").querySelectorAll("button").forEach((b) =>
    b.classList.toggle("filtro-activo", b.dataset.rango === insightsRango));
}

// Cambiar el rango de fechas: recalcula todo
$("#stats-filtros").addEventListener("click", (e) => {
  const b = e.target.closest("[data-rango]");
  if (!b || b.dataset.rango === insightsRango) return;
  insightsRango = b.dataset.rango;
  renderInsights();
});

// Lectura de la barra bajo el dedo o el mouse (en el celular no hay "title")
function leerBarra(e) {
  const lectura = $("#tendencia-lectura");
  if (!lectura) return;
  const col = e.target.closest && e.target.closest("[data-lectura]");
  document.querySelectorAll("#tendencia .cols__col--leida").forEach((c) => c.classList.toggle("cols__col--leida", c === col));
  if (col) col.classList.add("cols__col--leida");
  lectura.textContent = col ? col.dataset.lectura : lectura.dataset.resumen;
}
$("#tendencia").addEventListener("pointerover", leerBarra);
$("#tendencia").addEventListener("focusin", leerBarra);
$("#tendencia").addEventListener("pointerleave", () => leerBarra({ target: document.body }));

// Toggle día/semana/mes del gráfico de tendencia (encabezado re-renderizado)
$("#tendencia").addEventListener("click", (e) => {
  leerBarra(e);
  const b = e.target.closest("[data-gran]");
  if (!b || b.dataset.gran === insightsGranularidad) return;
  insightsGranularidad = b.dataset.gran;
  renderTendencia(calcularInsights(pedidosEnRango()).aprobados);
});

$("#etapas").addEventListener("click", (e) => {
  const b = e.target.closest("[data-etapa]");
  if (!b) return;
  etapaPedidos = b.dataset.etapa;
  if (busqueda) { busqueda = ""; $("#buscar-pedido").value = ""; buscarPedidos(); return; }
  renderPedidos();
});

$("#filtro-canal").addEventListener("change", (e) => {
  filtroCanal = e.target.value;
  renderPedidos();
});

// Tocar un renglón abre el detalle (salvo que se toque su botón)
$("#pedidos").addEventListener("click", (e) => {
  const fila = e.target.closest("[data-abrir]");
  if (fila && !e.target.closest("button, a, select, input")) abrirDetalle(fila.dataset.abrir);
});
$("#pedidos").addEventListener("keydown", (e) => {
  const fila = e.target.closest("[data-abrir]");
  if (fila && e.key === "Enter" && e.target === fila) abrirDetalle(fila.dataset.abrir);
});
$("#pedido-detalle").addEventListener("click", (e) => {
  if (e.target.closest("[data-cerrar-detalle]")) cerrarDetalle();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && pedidoAbierto && !$("#despacho-dialogo").open) cerrarDetalle();
});

async function manejarAccionPedido(e) {
  const boton = e.target.closest("[data-action]");
  if (!boton) return;
  const { action, id } = boton.dataset;

  if (action === "despachar") return abrirDespacho(id);

  // Un dato del contacto (teléfono, dirección, código…) o un mensaje armado
  if (action === "copiar-dato") {
    const valor = boton.dataset.valor || "";
    try {
      await navigator.clipboard.writeText(valor);
      avisar(`${boton.dataset.etiqueta || "Dato"} copiado`, { duracion: 1600 });
    } catch {
      prompt("Copiá el dato:", valor);
    }
    return;
  }

  // Un toque: el pedido queda entregado (sale de "Por despachar")
  if (action === "marcar-entregado") {
    cargando(boton, true);
    try {
      const r = await cambiarEstadoEntrega(id, "entregado");
      toast(r.avisado ? `✅ Entregado · le avisamos a ${r.avisado}` : "✅ Pedido marcado como entregado");
    } catch (err) {
      cargando(boton, false);
      toast(`⚠️ ${err.message}`);
    }
    return;
  }

  // Cancelar un pedido cobrado: el botón abre la confirmación dentro de la
  // tarjeta, y recién "Sí, cancelar" lo ejecuta.
  const tarjeta = boton.closest(".pedido");
  if (action === "cancelar" || action === "cancelar-volver") {
    const panel = tarjeta.querySelector("[data-cancelar]");
    panel.hidden = action === "cancelar-volver" || !panel.hidden;
    return;
  }
  if (action === "cancelar-confirmar") {
    const devolverStock = tarjeta.querySelector("[data-cancelar-stock]").checked;
    cargando(boton, true);
    try {
      await api("/api/admin-pedidos", { method: "POST", body: JSON.stringify({ accion: "cancelar", id, devolverStock }) });
      await cargarPedidos();
      if (devolverStock && TABS["tab-productos"].cargado) cargarProductos(); // el stock se ve ahí
      mensaje("#panel-message", `✅ Pedido cancelado${devolverStock ? " y stock devuelto" : ""}`, true);
    } catch (err) {
      mensaje("#panel-message", `⚠️ ${err.message}`);
      cargando(boton, false);
    }
    return;
  }

  // Copiar datos de envío formateados al portapapeles (1 click para despachar)
  if (action === "copiar-envio") {
    const pedido = (pedidosBusqueda || pedidosCache).find((p) => p.id === id);
    if (!pedido) return;
    const texto = textoCopiarEnvio(pedido);
    try {
      await navigator.clipboard.writeText(texto);
      const rotulo = boton.querySelector("span") || boton;
      const orig = rotulo.textContent;
      rotulo.textContent = "Copiado";
      boton.classList.add("hecho-suave");
      setTimeout(() => { rotulo.textContent = orig; boton.classList.remove("hecho-suave"); }, 1600);
    } catch {
      prompt("Copiá los datos del envío:", texto);
    }
    return;
  }

  // Guardar código de seguimiento del correo
  if (action === "guardar-tracking") {
    const caja = boton.closest("[data-despacho]");
    const input = caja && caja.querySelector("[data-tracking-input]");
    const codigo = input ? input.value.trim() : "";
    cargando(boton, true);
    try {
      const r = await api("/api/admin-pedidos", {
        method: "PATCH",
        body: JSON.stringify({ id, tracking_codigo: codigo }),
      });
      for (const lista of [pedidosCache, pedidosInsights, pedidosBusqueda].filter(Boolean)) {
        const copia = lista.find((p) => p.id === id);
        if (copia) {
          copia.tracking_codigo = r.tracking_codigo;
          copia.tracking_url = r.tracking_url;
        }
      }
      renderPedidos();
      toast(codigo ? "✅ Código de seguimiento guardado" : "Código de seguimiento borrado");
    } catch (err) {
      mensaje("#panel-message", `⚠️ ${err.message}`);
      cargando(boton, false);
    }
    return;
  }

  // Enviar mail de "Tu pedido fue despachado / está listo para retirar"
  if (action === "avisar-despacho") {
    const pedido = (pedidosBusqueda || pedidosCache).find((p) => p.id === id);
    const esEnvio = pedido && pedido.envio && pedido.envio.metodo === "envio";
    const pregunta = esEnvio
      ? "¿Enviar el mail de aviso de despacho al cliente (con el código de seguimiento si lo cargaste)?"
      : "¿Avisarle por mail al cliente que su pedido está listo para retirar?";
    if (!await confirmar(pregunta)) return;
    cargando(boton, true);
    try {
      const r = await api("/api/admin-mail", { method: "POST", body: JSON.stringify({ pedido_id: id, tipo: "despacho" }) });
      toast(`✅ Aviso enviado a ${r.para}`);
      cargando(boton, false, true);
    } catch (err) {
      mensaje("#panel-message", `⚠️ ${err.message}`);
      cargando(boton, false);
    }
    return;
  }

  if (action === "eliminar") {
    // Borrar un pedido cobrado no revierte nada: se avisa y se ofrece el camino correcto
    const pedido = (pedidosBusqueda || pedidosCache).find((p) => p.id === id);
    const pregunta = pedido && pedido.estado === "aprobado"
      ? "Este pedido está cobrado. Eliminarlo lo saca de las ventas, pero NO devuelve el stock ni los puntos.\n\nPara revertirlo, usá «Cancelar».\n\n¿Eliminarlo igual?"
      : "¿Eliminar este pedido definitivamente? No se puede deshacer.";
    if (!await confirmar(pregunta)) return;
  }
  if (action === "rechazar" && !await confirmar("¿Rechazar este pedido pendiente?")) return;
  let metodoPago = null;
  if (action === "aprobar") {
    const pedido = buscarPedido(id);
    if (pagableConTransferencia(pedido)) {
      metodoPago = await elegirPago(pedido);
      if (!metodoPago) return;
    } else if (!await confirmar(`¿Confirmar el cobro?\n\nSe descuenta el stock y se suman los puntos.${pedido && pedido.cliente_email ? ` Le llega la confirmación por mail a ${pedido.cliente_email}.` : ""}`)) return;
  }
  // Cambiar el monto cobrado (cupón olvidado, descuento a una conocida…)
  if (action === "ajustar-monto") {
    const pedido = buscarPedido(id);
    if (!pedido) return;
    const datos = await pedirAjuste(pedido);
    if (!datos) return;
    try {
      await api("/api/admin-pedidos", { method: "POST", body: JSON.stringify({ accion: "ajustar", id, ...datos }) });
      await cargarPedidos();
      avisar(`${numeroDe(pedido)}: ahora figura ${formato.format(datos.total)}`);
    } catch (err) {
      avisar(err.message, { tipo: "error" });
    }
    return;
  }

  // Pedido de WhatsApp ya cobrado a precio de lista que se pagó por transferencia
  if (action === "aplicar-transferencia") {
    const pedido = buscarPedido(id);
    if (!pedido || !await confirmar(`¿Aplicar el descuento por transferencia a ${numeroDe(pedido)}?\n\nEl total pasa de ${formato.format(pedido.total || 0)} a ${formato.format(totalConTransferencia(pedido))} y se ajustan los puntos que sumó.`, { boton: "Aplicar descuento" })) return;
    cargando(boton, true);
    try {
      await api("/api/admin-pedidos", { method: "POST", body: JSON.stringify({ accion: "transferencia", id }) });
      await cargarPedidos();
      avisar(`${numeroDe(pedido)}: cobrado por transferencia`);
    } catch (err) {
      mensaje("#panel-message", `⚠️ ${err.message}`);
      cargando(boton, false);
    }
    return;
  }
  if (action === "mail" && !await confirmar("¿Enviar el mail de confirmación al cliente?")) return;
  cargando(boton, true);
  try {
    if (action === "eliminar") {
      await api(`/api/admin-pedidos?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    } else if (action === "mail") {
      const r = await api("/api/admin-mail", { method: "POST", body: JSON.stringify({ pedido_id: id }) });
      await cargarPedidos();
      mensaje("#panel-message", `✅ Confirmación enviada a ${r.para}`, true);
      return;
    } else {
      const r = await api("/api/admin-pedidos", { method: "POST", body: JSON.stringify({ accion: action, id, ...(metodoPago ? { metodoPago } : {}) }) });
      if (action === "aprobar") avisar(r.confirmacion ? `Cobrado · confirmación enviada a ${r.confirmacion}` : "Cobrado");
    }
    await cargarPedidos();
  } catch (err) {
    mensaje("#panel-message", `⚠️ ${err.message}`);
    cargando(boton, false);
  }
}
$("#pedidos").addEventListener("click", manejarAccionPedido);
$("#pedido-detalle").addEventListener("click", manejarAccionPedido);

// Guarda el estado de entrega de un pedido y lo refleja en todas las copias
// (lista, búsqueda, Insights) y en Inicio. Lo usan el selector y el botón
// "Marcar como entregado". Devuelve el estado anterior para poder deshacer.
async function cambiarEstadoEntrega(id, estado) {
  const copias = [pedidosCache, pedidosInsights, pedidosBusqueda]
    .filter(Boolean)
    .map((lista) => lista.find((p) => p.id === id))
    .filter(Boolean);
  const r = await api("/api/admin-pedidos", {
    method: "PATCH",
    body: JSON.stringify({ id, estado_entrega: estado }),
  });
  for (const copia of copias) {
    copia.estado_entrega = r.estado_entrega;
    copia.despachado_en = r.despachado_en;
  }
  renderPedidos();
  renderInicio();
  return r;
}

// Corregir el método de pago de MP o actualizar el estado de entrega de un pedido
async function manejarCambioPedido(e) {
  const selectEntrega = e.target.closest("[data-estado-entrega]");
  if (selectEntrega) {
    const id = selectEntrega.dataset.id;
    const estadoEl = selectEntrega.parentElement.querySelector("[data-despacho-estado]");
    const anterior = (pedidosCache.find((p) => p.id === id) || {}).estado_entrega || "pendiente";
    selectEntrega.disabled = true;
    if (estadoEl) estadoEl.textContent = "Guardando…";
    try {
      await cambiarEstadoEntrega(id, selectEntrega.value);
      toast(`✅ Entrega actualizada`);
    } catch (err) {
      selectEntrega.value = anterior;
      if (estadoEl) estadoEl.textContent = `⚠️ ${err.message}`;
      selectEntrega.disabled = false;
    }
    return;
  }

  const select = e.target.closest("[data-metodo]");
  if (!select) return;
  const estado = select.parentElement.querySelector("[data-metodo-estado]");
  // El mismo pedido puede estar en la lista y en el conjunto de Insights: se
  // actualizan los dos para que la comisión se recalcule con el método nuevo.
  const copias = [pedidosCache, pedidosInsights, pedidosBusqueda]
    .filter(Boolean)
    .map((lista) => lista.find((p) => p.id === select.dataset.id))
    .filter(Boolean);
  const pedido = copias[0];
  const anterior = pedido ? pedido.mp_metodo : null;
  const ponerEstadoMetodo = (texto, ok = false, seVa = false) => {
    clearTimeout(estado.dataset.timer);
    estado.textContent = texto;
    estado.classList.toggle("pedido__metodo-estado--ok", ok);
    estado.classList.remove("pedido__metodo-estado--se-va");
    // El "✓ Guardado" se desvanece solo; el error queda hasta el próximo intento
    if (seVa) estado.dataset.timer = setTimeout(() => estado.classList.add("pedido__metodo-estado--se-va"), 1800);
  };
  select.disabled = true;
  ponerEstadoMetodo("Guardando…");
  try {
    const r = await api("/api/admin-pedidos", {
      method: "PATCH",
      body: JSON.stringify({ id: select.dataset.id, mp_metodo: select.value }),
    });
    for (const copia of copias) copia.mp_metodo = r.mp_metodo;
    ponerEstadoMetodo("✓ Guardado", true, true);
    renderInsights();
  } catch (err) {
    select.value = anterior || "";
    ponerEstadoMetodo(`⚠️ ${err.message}`);
  } finally {
    select.disabled = false;
  }
}
$("#pedidos").addEventListener("change", manejarCambioPedido);
$("#pedido-detalle").addEventListener("change", manejarCambioPedido);

// Botón esperando al servidor: círculo que gira y no se puede volver a tocar.
// Con `hecho`, muestra un tilde un momento antes de volver a la normalidad.
function cargando(boton, activo, hecho = false) {
  if (!boton) return;
  boton.disabled = activo;
  boton.classList.toggle("cargando", activo);
  if (!activo && hecho && boton.isConnected) {
    boton.classList.add("hecho");
    setTimeout(() => boton.classList.remove("hecho"), 900);
  }
}

$("#reload").addEventListener("click", async () => {
  const b = $("#reload");
  b.classList.add("gira");
  await cargarPedidos();
  b.classList.remove("gira");
});

// ===== Despachar en un paso =====
// Una sola ventana: datos para pegar en el correo, código de seguimiento y el
// aviso al cliente. Al confirmar: guarda el código, pasa el pedido a "En
// camino" (o "Listo para retirar") y, si se pidió, le manda el mail.
let despachoId = null;

// Los datos de entrega campo por campo, en el orden del formulario de
// Andreani, para copiarlos de a uno
function camposEnvio(p) {
  const e = p.envio || {};
  const campos = [["Nombre y apellido", e.nombre], ["Teléfono", e.telefono], ["Email", p.cliente_email]];
  if (e.opcionTipo === "sucursal") {
    campos.push(["Sucursal", [e.sucursal && e.sucursal.descripcion, e.sucursal && e.sucursal.direccion].filter(Boolean).join(" — ")]);
  } else {
    campos.push(["Calle y número", e.direccion]);
  }
  campos.push(["Código postal", e.cp], ["Localidad", e.ciudad], ["Provincia", e.provincia], ["Notas", e.notas]);
  if (e.servicio || e.transportista) campos.push(["Servicio", [e.transportista, e.servicio].filter(Boolean).join(" · ")]);
  return campos.filter(([, v]) => v && String(v).trim());
}

async function copiarConAviso(boton, texto, etiqueta) {
  try {
    await navigator.clipboard.writeText(texto);
    boton.textContent = "✓ Copiado";
    boton.classList.add("dlg__copiar--ok");
    setTimeout(() => { boton.textContent = etiqueta; boton.classList.remove("dlg__copiar--ok"); }, 1400);
  } catch {
    prompt("Copiá el dato:", texto);
  }
}

function abrirDespacho(id) {
  const p = buscarPedido(id);
  if (!p) return;
  despachoId = id;
  const retiro = esRetiro(p);
  const conCodigo = !retiro && !esEnvioLocal(p);
  const email = p.cliente_email;
  $("#despacho-titulo").textContent = `${retiro ? "Listo para retirar" : "Marcar como enviado"} ${numeroDe(p)}`;
  $("#despacho-cuerpo").innerHTML = `
    ${retiro ? `<p class="dlg__texto">${escapar((p.envio && p.envio.nombre) || "El cliente")} lo retira en La Plata.</p>` : `
      <div class="dlg__datos">
        <div class="dlg__datos-cabeza">
          <strong>${conCodigo ? `Datos para cargar en ${escapar((p.envio && p.envio.transportista) || "el correo")}` : "Datos de entrega"}</strong>
          <button type="button" class="dlg__copiar-todo" data-copiar-despacho>📋 Copiar todo</button>
        </div>
        <dl class="dlg__campos">${camposEnvio(p).map(([etiqueta, valor]) => `
          <div class="dlg__fila"><dt>${escapar(etiqueta)}</dt><dd><span>${escapar(valor)}</span>
            <button type="button" class="dlg__copiar" data-copiar-valor="${escapar(valor)}" aria-label="Copiar ${escapar(etiqueta)}">Copiar</button></dd></div>`).join("")}
        </dl>
      </div>`}
    ${conCodigo ? `<label class="dlg__campo">Código de seguimiento
        <input id="despacho-codigo" type="text" autocomplete="off" placeholder="Ej.: 360000123456789" value="${escapar(p.tracking_codigo || "")}">
      </label>` : ""}
    <label class="dlg__check">
      <input type="checkbox" id="despacho-avisar" ${email ? "checked" : "disabled"}>
      ${email
        ? `Avisarle por mail a ${escapar(email)}${conCodigo ? " (con el link de seguimiento)" : ""}`
        : "El pedido no tiene email: no se puede avisar por mail"}
    </label>`;
  $("#despacho-ok").textContent = retiro ? "Marcar listo para retirar" : "Marcar como enviado";
  cargando($("#despacho-ok"), false);
  mensaje("#despacho-mensaje", "");
  $("#despacho-dialogo").showModal();
  const codigo = $("#despacho-codigo");
  if (codigo && !codigo.value) codigo.focus();
}

$("#despacho-dialogo").addEventListener("click", async (e) => {
  if (e.target.closest("[data-cerrar-despacho]") || e.target === $("#despacho-dialogo")) return $("#despacho-dialogo").close();
  const valor = e.target.closest("[data-copiar-valor]");
  if (valor) return copiarConAviso(valor, valor.dataset.copiarValor, "Copiar");
  const todo = e.target.closest("[data-copiar-despacho]");
  if (todo) return copiarConAviso(todo, textoCopiarEnvio(buscarPedido(despachoId)), "📋 Copiar todo");
});

$("#despacho-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = buscarPedido(despachoId);
  if (!p) return $("#despacho-dialogo").close();
  const boton = $("#despacho-ok");
  const body = { id: p.id, estado_entrega: esRetiro(p) ? "listo_retiro" : "despachado" };
  const codigo = $("#despacho-codigo");
  if (codigo && codigo.value.trim()) body.tracking_codigo = codigo.value.trim();
  const avisar = $("#despacho-avisar").checked && !$("#despacho-avisar").disabled;
  cargando(boton, true);
  mensaje("#despacho-mensaje", "Guardando…", true);
  try {
    const r = await api("/api/admin-pedidos", { method: "PATCH", body: JSON.stringify(body) });
    for (const lista of [pedidosCache, pedidosInsights, pedidosBusqueda].filter(Boolean)) {
      const copia = lista.find((x) => x.id === p.id);
      if (!copia) continue;
      for (const campo of ["estado_entrega", "despachado_en", "tracking_codigo", "tracking_url"]) {
        if (r[campo] !== undefined) copia[campo] = r[campo];
      }
    }
    let aviso = "";
    if (avisar) {
      mensaje("#despacho-mensaje", "Avisando al cliente…", true);
      try {
        const m = await api("/api/admin-mail", { method: "POST", body: JSON.stringify({ pedido_id: p.id, tipo: "despacho" }) });
        aviso = ` · aviso enviado a ${m.para}`;
      } catch (err) {
        aviso = ` · ⚠️ el mail no salió (${err.message})`;
      }
    }
    $("#despacho-dialogo").close();
    renderPedidos();
    renderInicio();
    toast(`✅ ${numeroDe(p)} ${esRetiro(p) ? "listo para retirar" : "marcado como enviado"}${aviso}`);
  } catch (err) {
    mensaje("#despacho-mensaje", `⚠️ ${err.message}`);
    cargando(boton, false);
  }
});

// ===== Pedido manual (mayorista o venta directa) =====
// Para ventas que se cierran por fuera de la web: el precio lo fija el admin.
let catalogoManual = [];
let cuponManual = null;

function opcionesManual() {
  return catalogoManual.map((p) => `<optgroup label="${escapar(p.nombre)} (stock: ${p.stock})">
      ${presentacionesDe(p).map((x) => `<option value="${escapar(x.id)}" data-precio="${x.precio}">${escapar(p.nombre)} · ${escapar(x.nombre)} (lista ${formato.format(x.precio)})</option>`).join("")}
    </optgroup>`).join("");
}

function agregarLineaManual() {
  const linea = document.createElement("div");
  linea.className = "pm__linea";
  linea.innerHTML = `<select data-pm-pres aria-label="Producto">${opcionesManual()}</select>
    <input type="text" inputmode="numeric" autocomplete="off" value="1" data-pm-qty placeholder="Cant." aria-label="Cantidad">
    <input type="text" inputmode="decimal" autocomplete="off" data-pm-precio placeholder="Precio c/u" aria-label="Precio de cada uno">
    <button type="button" class="pm__quitar" data-pm-quitar aria-label="Quitar producto">✕</button>`;
  $("#pm-lineas").appendChild(linea);
  precioDeLista(linea);
  totalManual();
}

function precioDeLista(linea) {
  const select = linea.querySelector("[data-pm-pres]");
  const opcion = select.options[select.selectedIndex];
  linea.querySelector("[data-pm-precio]").value = opcion ? opcion.dataset.precio : "";
}

// Lee un entero como se escribe acá: "1.170" y "1170" son mil ciento setenta
// (el punto es separador de miles) y "1170,00" también. Devuelve NaN si no es
// un entero. Los campos son de texto y no `type="number"` a propósito: el
// navegador leía "1.170" como 1,17 y bloqueaba el guardado con un aviso críptico.
function enteroEscrito(texto) {
  const limpio = String(texto == null ? "" : texto)
    .replace(/[\s$]/g, "")
    .replace(/,0+$/, "")
    .replace(/\.(?=\d{3}(\.|$))/g, "");
  return /^\d+$/.test(limpio) ? Number(limpio) : NaN;
}

// Lee un precio como se escribe acá, con centavos opcionales después de la
// coma: "1.166,67", "1166,67" y "1170" valen. El punto seguido de tres cifras es
// separador de miles ("1.170" = 1170); cualquier otro punto se toma como coma.
// Devuelve NaN si no se entiende o tiene más de dos decimales.
function precioEscrito(texto) {
  const limpio = String(texto == null ? "" : texto)
    .replace(/[\s$]/g, "")
    .replace(/\.(?=\d{3}([.,]|$))/g, "")
    .replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(limpio) ? Number(limpio) : NaN;
}

// Las líneas del formulario en el formato de calcularDescuentosManual
function lineasManual() {
  return [...document.querySelectorAll("#pm-lineas .pm__linea")].map((l) => {
    const id = l.querySelector("[data-pm-pres]").value;
    const prod = catalogoManual.find((p) => (p.presentaciones || []).some((x) => x.id === id));
    const pres = prod && prod.presentaciones.find((x) => x.id === id);
    const qty = enteroEscrito(l.querySelector("[data-pm-qty]").value) || 0;
    const unidadesStock = pres ? pres.unidades_stock : 1;
    return {
      presentacion: id,
      qty,
      precioUnitario: precioEscrito(l.querySelector("[data-pm-precio]").value) || 0,
      unidades: unidadesStock * qty,
      esPack: unidadesStock > 1,
      esDrip: Boolean(prod && prod.tipo !== "simple" && unidadesStock === 1),
    };
  });
}

function totalManual() {
  // El 10% OFF siempre está a la vista: tildarlo elige "Transferencia" como
  // método de pago, y elegir otro método lo destilda (el servidor solo lo
  // aplica con transferencia).
  const esTransferencia = $("#pm-pago").value === "transferencia";
  const calc = calcularDescuentosManual(lineasManual(), {
    cupon: cuponManual,
    aplicarCantidad: $("#pm-off-cantidad").checked,
    aplicarTransferencia: esTransferencia && $("#pm-off-transferencia").checked,
  });
  const desglose = $("#pm-desglose");
  desglose.classList.toggle("pm__desglose--error", !calc.ok);
  if (!calc.ok) {
    desglose.textContent = `⚠️ ${calc.error}`;
    $("#pm-total").textContent = "—";
    return null;
  }
  const filas = [
    ["Descuento por cantidad", calc.descuentoCantidad],
    [`Cupón ${cuponManual ? cuponManual.codigo : ""}`, calc.descuentoCupon],
    ["Descuento por transferencia", calc.descuentoPago],
  ].filter(([, monto]) => monto > 0);
  desglose.innerHTML = filas.length
    ? [`<p><span>Subtotal</span><span>${formato.format(calc.subtotal)}</span></p>`,
       ...filas.map(([texto, monto]) => `<p><span>${escapar(texto)}</span><span>-${formato.format(monto)}</span></p>`)].join("")
    : "";
  $("#pm-total").textContent = formato.format(calc.total);
  return calc.total;
}

function mostrarCuponManual() {
  $("#pm-cupon-fila").hidden = Boolean(cuponManual);
  $("#pm-cupon-aplicado").hidden = !cuponManual;
  $("#pm-cupon-codigo").textContent = cuponManual ? cuponManual.codigo : "";
  totalManual();
}

$("#pm-cupon-aplicar").addEventListener("click", async () => {
  const codigo = $("#pm-cupon").value.trim();
  if (!codigo) return;
  try {
    const { cupon } = await api("/api/validar-cupon", {
      method: "POST",
      body: JSON.stringify({ codigo, email: $("#pm-email").value }),
    });
    cuponManual = cupon;
    mensaje("#pm-mensaje");
    mostrarCuponManual();
  } catch (err) {
    mensaje("#pm-mensaje", `⚠️ ${err.message}`);
  }
});
$("#pm-cupon-quitar").addEventListener("click", () => {
  cuponManual = null;
  $("#pm-cupon").value = "";
  mostrarCuponManual();
});
$("#pm-off-transferencia").addEventListener("change", () => {
  if ($("#pm-off-transferencia").checked) $("#pm-pago").value = "transferencia";
  totalManual();
});
$("#pm-pago").addEventListener("change", () => {
  if ($("#pm-pago").value !== "transferencia") $("#pm-off-transferencia").checked = false;
  totalManual();
});
$("#pm-off-cantidad").addEventListener("change", totalManual);

function cerrarPedidoManual() {
  $("#pedido-manual").hidden = true;
  $("#pedido-manual").reset();
  $("#pm-lineas").innerHTML = "";
  cuponManual = null;
  mostrarCuponManual();
  mensaje("#pm-mensaje");
}

// `datos` (opcional): { nombre, email, origen, lineas: [{ presentacion, qty, precio }] }
async function abrirPedidoManual(datos = null) {
  mensaje("#panel-message", "Cargando productos…");
  try {
    const { productos } = await api("/api/tienda");
    catalogoManual = productos.filter((p) => presentacionesDe(p).length);
    mensaje("#panel-message");
    if (!catalogoManual.length) { mensaje("#panel-message", "⚠️ No hay productos publicados para vender."); return; }
    $("#pedido-manual").hidden = false;
    $("#pm-lineas").innerHTML = "";
    const lineas = (datos && datos.lineas) || [];
    for (const l of lineas) {
      agregarLineaManual();
      const fila = $("#pm-lineas").lastElementChild;
      const select = fila.querySelector("[data-pm-pres]");
      if (![...select.options].some((o) => o.value === l.presentacion)) { fila.remove(); continue; }
      select.value = l.presentacion;
      fila.querySelector("[data-pm-qty]").value = String(l.qty);
      fila.querySelector("[data-pm-precio]").value = String(l.precio).replace(".", ",");
    }
    if (!$("#pm-lineas").children.length) agregarLineaManual();
    if (datos) {
      $("#pm-nombre").value = datos.nombre || "";
      $("#pm-email").value = datos.email || "";
      if (datos.origen && [...$("#pm-origen").options].some((o) => o.value === datos.origen)) {
        $("#pm-origen").value = datos.origen;
      }
    }
    totalManual();
    $("#pm-nombre").focus();
  } catch (err) {
    mensaje("#panel-message", `⚠️ ${err.message}`);
  }
}

$("#nuevo-pedido").addEventListener("click", () => {
  if (!$("#pedido-manual").hidden) { cerrarPedidoManual(); return; }
  abrirPedidoManual();
});

$("#pm-agregar").addEventListener("click", agregarLineaManual);
$("#pm-cancelar").addEventListener("click", cerrarPedidoManual);

$("#pm-lineas").addEventListener("change", (e) => {
  if (e.target.matches("[data-pm-pres]")) { precioDeLista(e.target.closest(".pm__linea")); totalManual(); }
});
$("#pm-lineas").addEventListener("input", totalManual);
$("#pm-lineas").addEventListener("click", (e) => {
  const quitar = e.target.closest("[data-pm-quitar]");
  if (!quitar) return;
  quitar.closest(".pm__linea").remove();
  totalManual();
});

$("#pedido-manual").addEventListener("submit", async (e) => {
  e.preventDefault();
  const items = lineasManual().map((l) => ({ presentacion: l.presentacion, qty: l.qty, precio: l.precioUnitario }));
  if (!items.length) { mensaje("#pm-mensaje", "⚠️ Agregá al menos un producto"); return; }

  // Se revisa acá, con un mensaje que diga qué corregir, en vez de dejar que el
  // navegador frene el envío sin explicar nada.
  for (const linea of document.querySelectorAll("#pm-lineas .pm__linea")) {
    const select = linea.querySelector("[data-pm-pres]");
    const producto = select.options[select.selectedIndex] ? select.options[select.selectedIndex].textContent.split(" (lista")[0] : "el producto";
    const revisar = (campo, texto) => {
      mensaje("#pm-mensaje", `⚠️ ${texto}`);
      linea.querySelector(campo).focus();
    };
    if (!(enteroEscrito(linea.querySelector("[data-pm-qty]").value) >= 1)) {
      revisar("[data-pm-qty]", `Revisá la cantidad de ${producto}: tiene que ser un número entero (ej.: 83).`);
      return;
    }
    if (!(precioEscrito(linea.querySelector("[data-pm-precio]").value) > 0)) {
      revisar("[data-pm-precio]", `Revisá el precio de ${producto}: escribilo en pesos, con coma para los centavos (ej.: 1170 o 1166,67).`);
      return;
    }
  }
  mensaje("#pm-mensaje");

  const total = totalManual();
  if (total === null) return;

  const cobrado = $("#pm-cobrado").checked;
  const aviso = cobrado ? "Se marca como cobrado y se descuenta el stock." : "Queda pendiente hasta que lo marques como cobrado.";
  if (!await confirmar(`¿Cargar este pedido por ${formato.format(total)}?\n\n${aviso}`)) return;

  const boton = $("#pm-guardar");
  cargando(boton, true);
  try {
    const r = await api("/api/admin-pedidos", {
      method: "POST",
      body: JSON.stringify({
        accion: "crear",
        origen: $("#pm-origen").value,
        nombre: $("#pm-nombre").value,
        email: $("#pm-email").value,
        metodo: $("#pm-metodo").value,
        notas: $("#pm-notas").value,
        cobrado,
        items,
        cupon: cuponManual ? cuponManual.codigo : null,
        aplicarCantidad: $("#pm-off-cantidad").checked,
        metodoPago: $("#pm-pago").value,
        aplicarTransferencia: $("#pm-off-transferencia").checked,
      }),
    });
    cerrarPedidoManual();
    await cargarPedidos();
    mensaje("#panel-message", `✅ Pedido ${numeroPedido(r.numero)} cargado por ${formato.format(r.total)}`, true);
    if (TABS["tab-productos"].cargado) cargarProductos(); // el stock se ve ahí
  } catch (err) {
    mensaje("#pm-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(boton, false);
  }
});

// ===== Navegación =====
// Un solo menú (barra lateral / barra de abajo) con destinos planos. Por
// dentro, Productos, Cupones, Reseñas y Ajustes siguen siendo pestañas de la
// sección Gestión (TABS); Ajustes es la única que muestra sus sub-pestañas.
// El destino va en el hash (#pedidos) para que recargar o "atrás" funcionen.
const DESTINOS = {
  inicio: { seccion: "inicio" },
  pedidos: { seccion: "pedidos" },
  insights: { seccion: "insights" },
  productos: { seccion: "gestion", tab: "tab-productos", titulo: "Productos y stock" },
  clientes: { seccion: "gestion", tab: "tab-clientes", titulo: "Clientes" },
  cupones: { seccion: "gestion", tab: "tab-cupones", titulo: "Cupones" },
  resenas: { seccion: "gestion", tab: "tab-resenas", titulo: "Reseñas" },
  presupuestos: { seccion: "gestion", tab: "tab-presupuestos", titulo: "Presupuestos" },
  gastos: { seccion: "gestion", tab: "tab-gastos", titulo: "Gastos" },
  ajustes: { seccion: "gestion", titulo: "Ajustes", ajustes: true },
};
const TABS_AJUSTES = ["tab-precios", "tab-envio", "tab-mercadopago", "tab-avisos"];
let tabAjustes = "tab-precios";
let destinoActual = null;

function irA(destino, { historial = true } = {}) {
  const d = DESTINOS[destino] || DESTINOS.inicio;
  destino = DESTINOS[destino] ? destino : "inicio";
  destinoActual = destino;
  if (destino === "pedidos") marcarPedidosVistos();
  for (const sec of ["inicio", "pedidos", "insights", "gestion"]) $(`#seccion-${sec}`).hidden = d.seccion !== sec;
  document.querySelectorAll("#nav [data-ir]").forEach((b) => {
    b.classList.toggle("nav__item--activo", b.dataset.ir === destino);
    if (b.dataset.ir === destino) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("#nav-mas").classList.toggle("nav__item--activo", ["clientes", "cupones", "resenas", "presupuestos", "gastos", "ajustes"].includes(destino));
  cerrarMenuMas();
  if (d.seccion === "gestion") {
    $("#gestion-titulo").textContent = d.titulo;
    $("#ajustes-tabs").hidden = !d.ajustes;
    activarTab(d.ajustes ? tabAjustes : d.tab);
  }
  // Insights trabaja con más pedidos que la lista: se traen al abrir la sección
  if (d.seccion === "insights") cargarPedidosInsights();
  if (d.seccion === "inicio") renderInicio();
  // Cada cambio de sección queda en el historial: "atrás" vuelve a la anterior
  if (location.hash.slice(1) !== destino) history[historial ? "pushState" : "replaceState"](null, "", `#${destino}`);
  window.scrollTo(0, 0);
}

function cerrarMenuMas() {
  $("#nav").classList.remove("nav--abierta");
  $("#nav-mas").setAttribute("aria-expanded", "false");
}

$("#nav").addEventListener("click", (e) => {
  if (e.target.closest("#nav-mas")) {
    const abierta = $("#nav").classList.toggle("nav--abierta");
    $("#nav-mas").setAttribute("aria-expanded", String(abierta));
    return;
  }
  if (e.target.closest("#nav-salir")) return cerrarSesion("");
  if (e.target.closest("#nav-buscar, [data-buscar]")) {
    cerrarMenuMas();
    return abrirBuscador();
  }
  if (e.target.closest("#nav-tema")) {
    const siguiente = TEMAS[(TEMAS.indexOf(temaActual()) + 1) % TEMAS.length];
    try { localStorage.setItem(TEMA_KEY, siguiente); } catch {}
    aplicarTema(siguiente);
    avisar(siguiente === "auto" ? "Tema automático: sigue al del dispositivo" : `Tema ${NOMBRE_TEMA[siguiente].toLowerCase()}`, { tipo: "info", duracion: 1800 });
    return;
  }
  const b = e.target.closest("[data-ir]");
  if (b) irA(b.dataset.ir);
});
// Tocar afuera cierra el menú "Más" del celular
document.addEventListener("click", (e) => {
  if ($("#nav").classList.contains("nav--abierta") && !e.target.closest("#nav")) cerrarMenuMas();
});
function seguirHash() {
  if (!$("#panel").hidden && location.hash.slice(1) !== destinoActual) irA(location.hash.slice(1), { historial: false });
}
window.addEventListener("popstate", seguirHash);
window.addEventListener("hashchange", seguirHash);

// Atajos y links internos (Inicio → Pedidos filtrados, etc.)
$("#seccion-inicio").addEventListener("click", (e) => {
  const ultimo = e.target.closest("[data-pedido]");
  if (ultimo) { irA("pedidos"); abrirDetalle(ultimo.dataset.pedido); return; }
  const tarea = e.target.closest("[data-tarea]");
  const link = e.target.closest("[data-ir]");
  const atajo = e.target.closest("[data-atajo]");
  if (tarea) {
    const { ir, etapa, ajustes, seg } = tarea.dataset;
    if (etapa) { etapaPedidos = etapa; filtroCanal = "todos"; $("#filtro-canal").value = "todos"; }
    if (ajustes) tabAjustes = ajustes;
    if (seg) { segmentoClientes = seg; }
    irA(ir);
    if (etapa) renderPedidos();
    if (seg) renderClientes();
  } else if (link) {
    irA(link.dataset.ir);
  } else if (atajo && atajo.dataset.atajo === "nuevo-pedido") {
    irA("pedidos");
    if ($("#pedido-manual").hidden) $("#nuevo-pedido").click();
  }
});

// ===== Buscador rápido =====
// "/" o Ctrl/⌘+K desde cualquier lado (o "Buscar" en el menú): pedidos (los
// de la lista y, por número o email, también los viejos), clientes y productos.
let productosBuscador = null; // si todavía no se abrió Productos
let buscadorTexto = "";
let buscadorRemotos = [];
let buscandoRemoto = false;
let buscadorTimer = null;

function normalizarBusqueda(t) {
  return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function crearBuscador() {
  const dlg = document.createElement("dialog");
  dlg.id = "buscador";
  dlg.className = "dlg rapido";
  dlg.setAttribute("aria-label", "Buscar");
  dlg.innerHTML = `<div class="rapido__caja">
      <svg class="ico rapido__lupa" aria-hidden="true"><use href="#a-buscar"/></svg>
      <input id="buscador-input" type="search" autocomplete="off" enterkeyhint="go"
        placeholder="Pedido (#0123), cliente, email o café" aria-label="Buscar" aria-controls="buscador-lista">
      <button type="button" class="rapido__esc" data-buscador-cerrar aria-label="Cerrar"><span class="rapido__esc-compu">Esc</span><span class="rapido__esc-celu">Cerrar</span></button>
    </div>
    <div class="rapido__lista" id="buscador-lista" role="listbox" aria-label="Resultados"></div>`;
  document.body.appendChild(dlg);
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-buscador-cerrar]")) return dlg.close();
    const r = e.target.closest("[data-resultado]");
    if (r) abrirResultado(r);
  });
  const input = dlg.querySelector("#buscador-input");
  input.addEventListener("input", () => {
    buscadorTexto = input.value;
    buscadorRemotos = [];
    renderBuscador();
    clearTimeout(buscadorTimer);
    buscadorTimer = setTimeout(buscarPedidosRemotos, 300);
  });
  input.addEventListener("keydown", moverEnBuscador);
  return dlg;
}

async function abrirBuscador() {
  const dlg = $("#buscador") || crearBuscador();
  if (dlg.open) return;
  buscadorTexto = "";
  buscadorRemotos = [];
  dlg.querySelector("#buscador-input").value = "";
  renderBuscador();
  dlg.showModal();
  dlg.querySelector("#buscador-input").focus();
  if (!productosPorId.size && !productosBuscador) {
    productosBuscador = [];
    try { productosBuscador = (await api("/api/admin-productos")).productos || []; } catch {}
    if (dlg.open) renderBuscador();
  }
}

// La base busca por número o por email: con un nombre suelto no hace falta
async function buscarPedidosRemotos() {
  const q = buscadorTexto.trim();
  if (q.length < 3 || /\s/.test(q)) return;
  buscandoRemoto = true;
  renderBuscador();
  try {
    const { pedidos } = await api(`/api/admin-pedidos?q=${encodeURIComponent(q.replace(/^#/, ""))}`);
    if (buscadorTexto.trim() === q) buscadorRemotos = pedidos || [];
  } catch {}
  buscandoRemoto = false;
  if ($("#buscador") && $("#buscador").open) renderBuscador();
}

function resultadosBuscador() {
  const q = normalizarBusqueda(buscadorTexto);
  if (!q) return [];
  const digitos = q.replace(/\D/g, "");
  const tiene = (...campos) => normalizarBusqueda(campos.filter(Boolean).join(" ")).includes(q);
  const telCoincide = (tel) => digitos.length >= 6 && String(tel || "").replace(/\D/g, "").includes(digitos);

  const vistos = new Set();
  const pedidos = [];
  for (const p of [...pedidosCache, ...buscadorRemotos]) {
    if (vistos.has(p.id)) continue;
    const e = p.envio || {};
    const exacto = Boolean(digitos) && /^#?\d+$/.test(q) && Number(p.numero) === Number(digitos);
    if (exacto || tiene(numeroDe(p), e.nombre, p.cliente_email) || telCoincide(e.telefono)) {
      vistos.add(p.id);
      pedidos.push({ p, exacto });
    }
  }
  pedidos.sort((a, b) => b.exacto - a.exacto || new Date(b.p.creado) - new Date(a.p.creado));

  const clientes = (clientesCache || []).filter((c) =>
    tiene(c.nombre, c.empresa, c.email, c.instagram, c.ciudad) || telCoincide(c.telefono));

  const listaProductos = productosPorId.size ? [...productosPorId.values()] : productosBuscador || [];
  const productos = listaProductos.filter((x) => tiene(x.nombre, x.origen, x.region));

  const etiquetaEtapa = (p) => {
    const etapa = etapaDe(p);
    return (ETAPAS[etapa] && ETAPAS[etapa].nombre) || (etapa === "carrito" ? "Sin pagar" : p.estado);
  };
  return [
    { titulo: "Pedidos", items: pedidos.slice(0, 6).map(({ p }) => ({
      tipo: "pedido", id: p.id, icono: "a-pedidos",
      titulo: `${numeroDe(p)} · ${(p.envio && p.envio.nombre) || p.cliente_email || "Sin datos"}`,
      sub: [formato.format(p.total || 0), etiquetaEtapa(p), new Date(p.creado).toLocaleDateString("es-AR", { day: "numeric", month: "short" })].join(" · "),
    })) },
    { titulo: "Clientes", items: clientes.slice(0, 5).map((c) => ({
      tipo: "cliente", id: c.clave, icono: "a-clientes",
      titulo: c.empresa ? `${c.empresa} · ${c.nombre}` : c.nombre || c.email || "Sin nombre",
      sub: [c.email || c.telefono, c.cantidadPedidos ? `${c.cantidadPedidos} compra${c.cantidadPedidos === 1 ? "" : "s"}` : "Sin compras"].filter(Boolean).join(" · "),
    })) },
    { titulo: "Productos", items: productos.slice(0, 5).map((x) => ({
      tipo: "producto", id: x.id, icono: "a-productos",
      titulo: x.nombre,
      sub: [`${x.stock ?? 0} en stock`, x.activo ? "Publicado" : "Oculto"].join(" · "),
    })) },
  ].filter((g) => g.items.length);
}

function renderBuscador() {
  const lista = $("#buscador-lista");
  if (!lista) return;
  const q = buscadorTexto.trim();
  if (!q) {
    lista.innerHTML = `<p class="rapido__ayuda">Escribí un número de pedido, un nombre, un email, un teléfono o un café.<br><span>Atajo: <kbd>/</kbd> o <kbd>Ctrl</kbd> + <kbd>K</kbd> desde cualquier pantalla.</span></p>`;
    return;
  }
  const grupos = resultadosBuscador();
  if (!grupos.length) {
    lista.innerHTML = `<p class="rapido__ayuda">${buscandoRemoto ? "Buscando en todos los pedidos…" : `Nada para “${escapar(q)}”.`}</p>`;
    return;
  }
  let indice = 0;
  lista.innerHTML = grupos.map((g) => `<div class="rapido__grupo">
      <p class="rapido__titulo">${g.titulo}</p>
      ${g.items.map((r) => `<button type="button" class="rapido__item${indice === 0 ? " activo" : ""}" role="option" data-resultado data-tipo="${r.tipo}" data-id="${escapar(r.id)}" data-indice="${indice++}">
          <span class="rapido__ico"><svg class="ico" aria-hidden="true"><use href="#${r.icono}"/></svg></span>
          <span class="rapido__texto"><strong>${escapar(r.titulo)}</strong><small>${escapar(r.sub)}</small></span>
          <svg class="ico rapido__flecha" aria-hidden="true"><use href="#a-flecha"/></svg>
        </button>`).join("")}
    </div>`).join("") + (buscandoRemoto ? `<p class="rapido__ayuda rapido__ayuda--chica">Buscando también en pedidos viejos…</p>` : "");
}

function moverEnBuscador(e) {
  const items = [...document.querySelectorAll("#buscador-lista [data-resultado]")];
  if (!items.length) return;
  let actual = items.findIndex((x) => x.classList.contains("activo"));
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    actual = (actual + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items.forEach((x, j) => x.classList.toggle("activo", j === actual));
    items[actual].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    abrirResultado(items[Math.max(0, actual)]);
  }
}

function abrirResultado(boton) {
  const { tipo, id } = boton.dataset;
  $("#buscador").close();
  if (tipo === "pedido") {
    const p = buscarPedido(id) || buscadorRemotos.find((x) => x.id === id);
    if (p && !pedidosCache.some((x) => x.id === id)) pedidosExtra.set(id, p);
    irA("pedidos");
    abrirDetalle(id);
  } else if (tipo === "cliente") {
    irA("clientes");
    abrirClienteDetalle(id);
  } else if (tipo === "producto") {
    irA("productos");
    resaltarProducto(id);
  }
}

// Productos puede estar cargando: espera la tarjeta (hasta 4 s) y la marca
async function resaltarProducto(id) {
  for (let i = 0; i < 40; i++) {
    const fila = document.querySelector(`#productos-columnas [data-producto="${CSS.escape(id)}"]`);
    if (fila) {
      fila.scrollIntoView({ behavior: "smooth", block: "center" });
      fila.classList.remove("fila--resaltada");
      void fila.offsetWidth;
      fila.classList.add("fila--resaltada");
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

document.addEventListener("keydown", (e) => {
  if ($("#panel").hidden) return;
  const escribiendo = e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
  if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    abrirBuscador();
  } else if (e.key === "/" && !escribiendo && !document.querySelector("dialog[open]")) {
    e.preventDefault();
    abrirBuscador();
  }
});

$("#lista-preparar").addEventListener("click", abrirListaPreparar);

// ===== Inicio =====
// Lo que hay que hacer ahora (con link a donde se hace) y cómo vienen las
// ventas. Sale de lo que el panel ya trae: los últimos pedidos, las reseñas y
// el stock de los productos.
let productosInicio = null; // [{ nombre, stock, activo, tipo, descontinuado }]
const STOCK_BAJO = 5;

function cargarStockInicio() {
  api("/api/admin-productos")
    .then((d) => { productosInicio = Array.isArray(d.productos) ? d.productos : []; renderInicio(); })
    .catch(() => {});
}

function ventasEntre(desde, hasta) {
  const lista = pedidosCache.filter((p) => p.estado === "aprobado" && new Date(p.creado) >= desde && new Date(p.creado) < hasta);
  return { total: lista.reduce((t, p) => t + Number(p.total || 0), 0), cantidad: lista.length };
}

function kpiInicio(etiqueta, actual, previo, nota) {
  let delta = "";
  if (previo && previo.total > 0) {
    const pct = Math.round(((actual.total - previo.total) / previo.total) * 100);
    delta = `<span class="kpi-mini__delta ${pct >= 0 ? "kpi-mini__delta--sube" : "kpi-mini__delta--baja"}">${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}%</span>`;
  }
  return `<div class="kpi-mini">
      <span class="kpi-mini__label">${etiqueta}</span>
      <strong class="kpi-mini__valor">${formato.format(actual.total)}</strong>
      <span class="kpi-mini__nota">${actual.cantidad} venta${actual.cantidad === 1 ? "" : "s"}${nota ? ` · ${nota}` : ""} ${delta}</span>
    </div>`;
}

function tareasPendientes() {
  const en = (etapa) => pedidosCache.filter((p) => etapaDe(p) === etapa).length;
  const cobrar = en("por_cobrar"), preparar = en("por_preparar"), camino = en("en_camino");
  const resenas = (resenasCache || []).filter((r) => r.pendiente);
  const bajos = (productosInicio || []).filter((p) => p.activo && !p.descontinuado && Number(p.stock) <= STOCK_BAJO);
  const seguimientos = Number((clientesResumen && clientesResumen.seguimiento) || 0);
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const tareas = [];
  if (preparar) tareas.push({ icono: "a-camion", ir: "pedidos", etapa: "por_preparar", texto: `${plural(preparar, "pedido", "pedidos")} por preparar`, nota: "Cobrados y todavía sin despachar" });
  if (cobrar) tareas.push({ icono: "a-chat", ir: "pedidos", etapa: "por_cobrar", texto: `${plural(cobrar, "pedido", "pedidos")} sin cobrar`, nota: "De WhatsApp o cargados a mano: marcalos cobrados cuando paguen" });
  if (seguimientos) tareas.push({ icono: "a-clientes", ir: "clientes", seg: "seguimiento", texto: `${plural(seguimientos, "seguimiento pendiente", "seguimientos pendientes")}`, nota: "Contactos agendados para hoy o presupuestos sin respuesta" });
  if (resenas.length) tareas.push({ icono: "a-resenas", ir: "resenas", texto: `${plural(resenas.length, "reseña", "reseñas")} para aprobar`, nota: "No se publican hasta que las apruebes" });
  if (bajos.length) tareas.push({ icono: "a-alerta", ir: "productos", texto: `Stock bajo en ${plural(bajos.length, "producto", "productos")}`, nota: bajos.map((p) => `${p.nombre} (${p.stock})`).join(", ") });
  if (pushPendiente) tareas.push({ icono: "a-alerta", ir: "ajustes", ajustes: "tab-avisos", texto: "Activá las notificaciones en este dispositivo", nota: "Te avisa cada venta aunque el panel esté cerrado" });
  if (camino) tareas.push({ icono: "a-pedidos", ir: "pedidos", etapa: "en_camino", texto: `${plural(camino, "pedido", "pedidos")} en camino`, nota: "Marcalos entregados cuando lleguen" });
  return { tareas, despachar: cobrar + preparar, resenas: resenas.length, bajos: bajos.length, seguimientos };
}

function actualizarBadges({ despachar, resenas, bajos, seguimientos }) {
  const poner = (id, n) => { const b = $(id); if (!b) return; b.hidden = !n; b.textContent = n || ""; };
  poner("#badge-pedidos", despachar);
  poner("#badge-productos", bajos);
  poner("#badge-resenas", resenas);
  poner("#badge-clientes", seguimientos);
  $("#badge-mas").hidden = !(resenas || seguimientos);
}

function renderInicio() {
  const pend = tareasPendientes();
  actualizarBadges(pend);
  if ($("#seccion-inicio").hidden) return;

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dia = 24 * 3600 * 1000;
  const manana = new Date(hoy.getTime() + dia);
  const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  const inicioMesPrevio = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const mismoDiaMesPrevio = new Date(inicioMesPrevio.getTime() + (manana - inicioMes));
  const fecha = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  $("#inicio-fecha").textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1);
  $("#inicio-kpis").innerHTML =
    kpiInicio("Hoy", ventasEntre(hoy, manana), ventasEntre(new Date(hoy.getTime() - 7 * dia), new Date(manana.getTime() - 7 * dia)), "vs. el mismo día la semana pasada") +
    kpiInicio("Últimos 7 días", ventasEntre(new Date(manana.getTime() - 7 * dia), manana), ventasEntre(new Date(manana.getTime() - 14 * dia), new Date(manana.getTime() - 7 * dia))) +
    kpiInicio("Este mes", ventasEntre(inicioMes, manana), ventasEntre(inicioMesPrevio, mismoDiaMesPrevio), "vs. el mes pasado a esta altura");

  $("#inicio-tareas").innerHTML = pend.tareas.length
    ? pend.tareas.map((t) => `<button class="tarea" data-tarea data-ir="${t.ir}"${t.etapa ? ` data-etapa="${t.etapa}"` : ""}${t.ajustes ? ` data-ajustes="${t.ajustes}"` : ""}${t.seg ? ` data-seg="${t.seg}"` : ""}>
          <span class="tarea__ico"><svg><use href="#${t.icono}"/></svg></span>
          <span class="tarea__texto"><strong>${escapar(t.texto)}</strong><small>${escapar(t.nota)}</small></span>
          <svg class="tarea__flecha"><use href="#a-flecha"/></svg>
        </button>`).join("")
    : estadoVacio({ icono: "a-check", titulo: "Todo al día", texto: "No hay nada pendiente. Buen momento para un café ☕" });

  const ultimos = pedidosCache.slice(0, 6);
  $("#inicio-ultimos").innerHTML = ultimos.length
    ? ultimos.map((p) => {
        const nombre = (p.envio && p.envio.nombre) || p.cliente_email || "Sin datos";
        const cuando = new Date(p.creado).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        return `<button class="ultimo" data-pedido="${escapar(p.id)}">
            ${avatar(nombre, true)}
            <span class="ultimo__quien"><strong>${escapar(nombre)}</strong><small>${escapar(numeroDe(p))} · ${escapar(CANALES[p.origen] || p.origen || "")} · ${escapar(cuando)}</small></span>
            <span class="ultimo__der"><strong>${formato.format(p.total || 0)}</strong><span class="estado estado--${escapar(p.estado)}">${escapar(p.estado)}</span></span>
          </button>`;
      }).join("")
    : estadoVacio({ icono: "a-pedidos", titulo: "Todavía no hay pedidos", texto: "Cuando entre la primera venta, aparece acá." });
}
// ===== Productos y stock (unificados) =====
// Una sola lista: cada producto muestra su estado y su stock, con la carga
// por gramos y el publicar/ocultar en la misma fila.
let gramosPorUnidad = 12;

// Fila de un producto (café o simple) para la lista de Productos y Stock
// Nivel de stock para la barra y la etiqueta (mismo umbral que "Stock bajo" de Inicio)
function nivelStock(stock) {
  const n = Number(stock) || 0;
  if (n <= 0) return { clase: "bajo", texto: "Agotado" };
  if (n <= STOCK_BAJO) return { clase: "bajo", texto: "Stock bajo" };
  if (n <= STOCK_BAJO * 3) return { clase: "medio", texto: "Reponer pronto" };
  return { clase: "ok", texto: "Bien de stock" };
}
function pintarStock(fila, stock) {
  const tope = Number(fila.dataset.stockTope) || 1;
  const nivel = nivelStock(stock);
  const barra = fila.querySelector("[data-stock-barra]");
  if (barra) {
    barra.className = `prod__barra prod__barra--${nivel.clase}`;
    barra.firstElementChild.style.width = `${Math.min(100, Math.max(0, (Number(stock) || 0) / tope * 100))}%`;
  }
  const etiqueta = fila.querySelector("[data-stock-nivel]");
  if (etiqueta) { etiqueta.className = `prod__nivel prod__nivel--${nivel.clase}`; etiqueta.textContent = nivel.texto; }
}

// Tarjeta de producto: foto, publicado (interruptor), stock en barra y la carga
// de stock (por gramos de café o en unidades). Se llama con (p, i, lista): la
// barra se mide contra el que más stock tiene del mismo bloque.
function filaProductoStock(p, _i, lista = []) {
  const esSimple = p.tipo === "simple";
  const unidad = esSimple ? "unidades" : "bags";
  const tope = Math.max(STOCK_BAJO * 4, ...lista.map((x) => Number(x.stock) || 0));
  const nivel = nivelStock(p.stock);
  const ancho = Math.min(100, (Number(p.stock) || 0) / tope * 100);
  const chips = [
    p.origen ? `<span class="prod__chip">${escapar(p.origen)}</span>` : "",
    p.descontinuado ? `<span class="prod__chip prod__chip--alerta">Sin reposición</span>` : "",
    p.imagen ? "" : `<span class="prod__chip prod__chip--alerta">Sin foto</span>`,
  ].join("");
  return `<article class="fila prod${p.activo ? "" : " fila--inactivo"}" data-producto="${escapar(p.id)}" data-fila-tipo="${esSimple ? "simple" : "cafe"}" data-stock-tope="${tope}">
      <div class="prod__cabeza">
        ${p.imagen ? `<img class="prod__foto" src="${escapar(p.imagen)}" alt="" loading="lazy">` : `<span class="prod__foto prod__foto--vacia">${escapar((p.nombre || "?")[0])}</span>`}
        <div class="fila__info prod__info">
          <strong>${escapar(p.nombre)}</strong>
          ${chips ? `<div class="prod__chips">${chips}</div>` : ""}
        </div>
        <button type="button" class="switch" role="switch" aria-checked="${Boolean(p.activo)}" data-producto-toggle="${escapar(p.id)}" data-activo="${Boolean(p.activo)}" title="${p.activo ? "Se ve en la tienda: tocá para ocultarlo" : "Oculto: tocá para publicarlo en la tienda"}">
          <span class="switch__pista"></span><span>${p.activo ? "Publicado" : "Oculto"}</span>
        </button>
      </div>
      <div class="prod__stock">
        <div class="prod__stock-linea">
          <span class="prod__stock-num"><b data-stock-de="${escapar(p.id)}">${escapar(p.stock)}</b><small>${unidad}</small></span>
          <span class="prod__nivel prod__nivel--${nivel.clase}" data-stock-nivel>${nivel.texto}</span>
        </div>
        <div class="prod__barra prod__barra--${nivel.clase}" data-stock-barra><i style="width:${ancho}%"></i></div>
      </div>
      <div class="fila__form">
        <label class="prod__carga">
          ${esSimple
            ? `<input type="number" min="0" step="1" inputmode="numeric" placeholder="Unidades" data-unidades aria-label="Unidades para ${escapar(p.nombre)}">`
            : `<input type="number" min="0" step="1" inputmode="numeric" placeholder="Gramos de café" data-gramos aria-label="Gramos de café para ${escapar(p.nombre)}">
          <span class="fila__preview" data-preview>= 0 bags</span>`}
        </label>
        <div class="segmento" role="group" aria-label="Cambiar el stock">
          <button type="button" data-stock-action="sumar" disabled><svg class="ico"><use href="#a-mas-uno"/></svg>Sumar</button>
          <button type="button" data-stock-action="restar" disabled><svg class="ico"><use href="#a-menos"/></svg>Restar</button>
          <button type="button" data-stock-action="fijar" disabled title="Reemplaza el stock por este número">Fijar</button>
        </div>
        <div class="prod__mas">
          <button type="button" data-producto-editar="${escapar(p.id)}"><svg class="ico"><use href="#a-editar"/></svg>Editar</button>
          <button type="button" data-desc-toggle="${escapar(p.id)}" data-desc="${Boolean(p.descontinuado)}" title="Producto sin reposición: la tienda muestra 'Últimas N unidades' en vez del stock normal"><svg class="ico"><use href="#${p.descontinuado ? "a-recargar" : "a-ban"}"/></svg>${p.descontinuado ? "Reponer" : "Sin reposición"}</button>
          <button type="button" class="prod__borrar" data-producto-eliminar="${escapar(p.id)}" title="Eliminar producto" aria-label="Eliminar ${escapar(p.nombre)}"><svg class="ico"><use href="#a-tacho"/></svg></button>
        </div>
      </div>
    </article>`;
}

// Formulario para corregir los datos de un producto, abierto dentro de su fila.
// Stock, precios y publicación se manejan aparte: acá no se tocan.
// Selector de 1 a 5 (o vacío) para el perfil de sabor de un café
function selectorPerfil(p, clave, etiqueta) {
  const actual = Number(p[clave]) || 0;
  const opciones = [`<option value=""${actual ? "" : " selected"}>Sin dato</option>`]
    .concat([1, 2, 3, 4, 5].map((n) => `<option value="${n}"${n === actual ? " selected" : ""}>${n} · ${"●".repeat(n)}${"○".repeat(5 - n)}</option>`));
  return `<label class="pm__campo">${etiqueta}<select data-ed="${clave}">${opciones.join("")}</select></label>`;
}

// ===== Vista previa del producto =====
// La tarjeta como se ve en la tienda, con lo que se va escribiendo en el
// editor: nombre, origen, SCA, notas, perfil de sabor, foto y precio.
// Misma regla que la tienda para separar notas (separarNotas, supabase.js)
function notasDeTexto(texto) {
  const limpio = String(texto || "").trim();
  if (!limpio) return [];
  return limpio
    .split(limpio.includes(";") ? ";" : ",")
    .map((n) => n.trim())
    .filter((n) => /[\p{L}\p{N}]/u.test(n))
    .map((n) => n.charAt(0).toUpperCase() + n.slice(1));
}

function tarjetaVistaPrevia(d, imagen) {
  const esCafe = d.tipo !== "simple";
  const notas = notasDeTexto(d.notas);
  const perfil = ["perfil_dulzor", "perfil_acidez", "perfil_cuerpo"].map((k) => Number(d[k]));
  const conPerfil = perfil.every((n) => Number.isInteger(n) && n >= 1 && n <= 5);
  const precio = (preciosCache.find((x) => x.id === d.id) || {}).precio;
  return `<div class="vp-card">
      <div class="vp-card__img">
        ${imagen ? `<img src="${escapar(imagen)}" alt="">` : `<span class="vp-card__sin-foto"><svg class="ico" aria-hidden="true"><use href="#a-foto"/></svg>Sin foto</span>`}
        ${d.origen ? `<span class="vp-card__origen">${escapar(d.origen)}</span>` : ""}
      </div>
      <div class="vp-card__cuerpo">
        <div class="vp-card__titulo">
          <strong>${escapar(d.nombre || "Sin nombre")}</strong>
          ${d.sca ? `<span class="vp-card__sca">SCA ${escapar(d.sca)}</span>` : ""}
        </div>
        ${notas.length
          ? `<p class="vp-card__notas">${notas.map(escapar).join(" · ")}</p>`
          : esCafe ? `<p class="vp-card__falta">Sin notas de sabor</p>` : ""}
        ${conPerfil ? `<dl class="vp-perfil">${["Dulzor", "Acidez", "Cuerpo"].map((et, i) => `<div><dt>${et}</dt><dd aria-label="${et}: ${perfil[i]} de 5">${Array.from({ length: 5 }, (_, j) => `<i${j < perfil[i] ? ' class="lleno"' : ""}></i>`).join("")}</dd></div>`).join("")}</dl>` : ""}
        ${precio ? `<p class="vp-card__precio"><b>${formato.format(precio)}</b>${esCafe ? " la taza" : ""}<small>${formato.format(precioTransferencia(precio))} con transferencia</small></p>` : ""}
      </div>
    </div>`;
}

function refrescarVistaPrevia(form) {
  const caja = form.querySelector("[data-vista-previa-tarjeta]");
  if (!caja) return;
  const base = productosPorId.get(form.dataset.editor) || {};
  const datos = { ...base };
  form.querySelectorAll("[data-ed]").forEach((c) => { datos[c.dataset.ed] = c.value; });
  const miniatura = form.querySelector("[data-ed-thumb]");
  const imagen = miniatura && !miniatura.hidden && miniatura.getAttribute("src") ? miniatura.src : base.imagen;
  caja.innerHTML = tarjetaVistaPrevia(datos, imagen);
}

// El precio sale de Precios: si todavía no se abrió, se trae una vez
let preciosVistaPrevia = null;
function asegurarPreciosVistaPrevia() {
  if (preciosCache.length || preciosVistaPrevia) return;
  preciosVistaPrevia = api("/api/admin-precios")
    .then((d) => {
      if (!preciosCache.length) preciosCache = d.productos || [];
      document.querySelectorAll("#productos-columnas [data-editor]").forEach(refrescarVistaPrevia);
    })
    .catch(() => { preciosVistaPrevia = null; });
}

function formularioDatosProducto(p) {
  const campo = (clave, etiqueta, max) => `<label class="pm__campo">${etiqueta}
      <input data-ed="${clave}" maxlength="${max}" value="${escapar(p[clave])}"></label>`;
  // Las tazas y otros no llevan los datos del café
  const llevaDatosDeCafe = p.tipo !== "simple" || p.categoria === "cafe_bolsa";
  return `<form class="cupon-form fila__editor" data-editor="${escapar(p.id)}">
      <div class="vista-previa">
        <p class="vista-previa__titulo">Así se ve en la tienda</p>
        <div data-vista-previa-tarjeta>${tarjetaVistaPrevia(p, p.imagen)}</div>
      </div>
      <label class="pm__campo">Nombre
        <input data-ed="nombre" maxlength="60" required value="${escapar(p.nombre)}"></label>
      ${p.tipo === "simple" ? selectorCategoria(p) : ""}
      ${llevaDatosDeCafe ? `<div class="fila__editor-grilla">
        ${campo("origen", "Origen", 60)}${campo("region", "Región", 80)}
        ${campo("variedad", "Variedad", 80)}${campo("proceso", "Proceso", 60)}
        ${campo("tostador", "Tostador", 60)}${campo("sca", "Puntaje SCA", 10)}
      </div>
      ${campo("notas", "Notas separadas por coma (ej. Caramelo, Cítrico)", 200)}
      ${"perfil_dulzor" in p ? `<div class="fila__editor-perfil">
        <p class="fila__editor-perfil-titulo">Perfil de sabor <span>(de 1 a 5; se ve en la tienda y en "¿Cuál es para vos?")</span></p>
        <div class="fila__editor-grilla">${selectorPerfil(p, "perfil_dulzor", "Dulzor")}${selectorPerfil(p, "perfil_acidez", "Acidez")}${selectorPerfil(p, "perfil_cuerpo", "Cuerpo")}</div>
      </div>` : ""}` : ""}
      <label class="pm__campo">Descripción
        <textarea data-ed="descripcion" maxlength="600" rows="3">${escapar(p.descripcion)}</textarea></label>
      ${p.tipo !== "simple" ? `<label class="prod-foto prod-foto--etiqueta">
        <span>🏷️ Crear la foto desde la etiqueta <em>(el PDF o PNG de Canva: se monta sola sobre la bolsa)</em></span>
        <input data-ed-etiqueta type="file" accept="application/pdf,image/png,image/jpeg" aria-label="Etiqueta de ${escapar(p.nombre)}">
      </label>` : ""}
      <label class="prod-foto">
        <span>📷 ${p.imagen ? "Cambiar la foto" : "Agregar una foto"}${p.tipo !== "simple" ? " (o subir una propia)" : ""}</span>
        <input data-ed-foto type="file" accept="image/webp,image/jpeg,image/png,image/avif" aria-label="Foto de ${escapar(p.nombre)}">
      </label>
      <img class="prod-thumb" data-ed-thumb src="${escapar(p.imagen)}" alt=""${p.imagen ? "" : " hidden"}>
      <p class="mensaje" data-ed-mensaje></p>
      <div class="entrega__row">
        <button type="button" class="pm__cancelar" data-editor-cerrar>Cancelar</button>
        <button type="submit">Guardar cambios</button>
      </div>
    </form>`;
}

function listaOVacio(productos, vacioTexto) {
  return productos.length
    ? productos.map(filaProductoStock).join("")
    : estadoVacio({ icono: "a-productos", texto: escapar(vacioTexto) });
}

// ===== Categorías de productos simples =====
// Dos fijas y las propias que se crean con "＋ Nueva categoría" (ver motor.js).
const NOMBRE_CATEGORIA = { cafe_bolsa: "Café en bolsa (1/4)", merch: "Tazas y otros" };
function categoriasPropias() {
  return [...new Set([...productosPorId.values()]
    .filter((p) => p.tipo === "simple" && esCategoriaPropia(p.categoria))
    .map((p) => p.categoria))].sort((a, b) => a.localeCompare(b, "es"));
}
// Chips del alta: las fijas, las propias que ya existen y "＋ Nueva categoría"
function renderChipsCategoria() {
  const caja = $("#prod-categoria");
  const fijas = [["cafe_bolsa", "🛍️ Café en bolsa (1/4)"], ["merch", "🏷️ Tazas y otros"]];
  const opciones = fijas.concat(categoriasPropias().map((c) => [c, `🗂️ ${c}`]), [["__nueva", "＋ Nueva categoría"]]);
  caja.innerHTML = opciones.map(([valor, texto]) =>
    `<button type="button" class="px-chip${valor === productoCategoria ? " px-chip--activo" : ""}" data-categoria="${escapar(valor)}">${escapar(texto)}</button>`).join("");
}
// Selector de categoría en el editor de un producto simple
function selectorCategoria(p) {
  const actual = p.categoria || "merch";
  const valores = ["cafe_bolsa", "merch", ...categoriasPropias()];
  if (!valores.includes(actual)) valores.push(actual);
  return `<label class="pm__campo">Categoría
      <select data-ed="categoria">${valores.map((v) => `<option value="${escapar(v)}"${v === actual ? " selected" : ""}>${escapar(NOMBRE_CATEGORIA[v] || v)}</option>`).join("")}
        <option value="__nueva">＋ Nueva categoría…</option></select></label>
    <label class="pm__campo" data-cat-nueva hidden>Nombre de la nueva categoría
      <input data-cat-nueva-input maxlength="40" placeholder="ej. Packs y regalos"></label>`;
}

// Se agrupan en tres bloques: drip bags (café), café en bolsa 1/4 y tazas/otros
let productosPorId = new Map();

function renderProductos(productos) {
  $("#stock-gpu").textContent = gramosPorUnidad;
  const lista = productos || [];
  productosPorId = new Map(lista.map((p) => [p.id, p]));
  const cafes = lista.filter((p) => p.tipo !== "simple");
  const cafe14 = lista.filter((p) => p.tipo === "simple" && p.categoria === "cafe_bolsa");
  const merch = lista.filter((p) => p.tipo === "simple" && p.categoria !== "cafe_bolsa" && !esCategoriaPropia(p.categoria));
  const propias = categoriasPropias();
  $("#productos-categorias-propias").innerHTML = propias.map((cat) => `<section class="productos-bloque">
      <h4 class="productos-bloque__titulo">🗂️ ${escapar(cat)}</h4>
      <div class="lista">${listaOVacio(lista.filter((p) => p.categoria === cat), "")}</div>
    </section>`).join("");
  renderChipsCategoria();

  $("#productos-lista-cafe").innerHTML = listaOVacio(cafes, "No hay drip bags todavía.");
  $("#productos-lista-cafe14").innerHTML = listaOVacio(cafe14, "No hay café en bolsa todavía.");
  $("#productos-lista-merch").innerHTML = listaOVacio(merch, "No hay tazas ni otros productos todavía.");
}

async function cargarProductos() {
  esqueletoSiVacio("#productos-lista-cafe", 3, "alta");
  esqueletoSiVacio("#productos-lista-cafe14", 1, "alta");
  esqueletoSiVacio("#productos-lista-merch", 2, "alta");
  try {
    // La vista previa del costo y los gramos por bag salen de la config
    if (!cfgPrecios) {
      try {
        const d = await api("/api/admin-config");
        cfgPrecios = d.cfg;
        insumosCache = d.insumos;
      } catch {}
    }
    if (cfgPrecios && cfgPrecios.gramosPorBag) gramosPorUnidad = cfgPrecios.gramosPorBag;
    const { productos } = await api("/api/admin-productos");
    renderProductos(productos);
    mensaje("#producto-message", "");
  } catch (err) {
    mensaje("#producto-message", `⚠️ ${err.message}`);
  }
}

$("#productos-columnas").addEventListener("input", (e) => {
  const editor = e.target.closest("[data-editor]");
  if (editor) {
    if (e.target.matches('[data-ed="categoria"]')) {
      const nueva = editor.querySelector("[data-cat-nueva]");
      nueva.hidden = e.target.value !== "__nueva";
      if (!nueva.hidden) nueva.querySelector("input").focus();
    }
    return refrescarVistaPrevia(editor);
  }
  const gramosInput = e.target.closest("[data-gramos]");
  if (gramosInput) {
    const fila = gramosInput.closest(".fila");
    const unidades = Math.floor((Number(gramosInput.value) || 0) / gramosPorUnidad);
    fila.querySelector("[data-preview]").textContent = `= ${unidades} bags`;
    const vacio = gramosInput.value.trim() === "";
    fila.querySelector('[data-stock-action="sumar"]').disabled = unidades <= 0;
    fila.querySelector('[data-stock-action="restar"]').disabled = unidades <= 0;
    fila.querySelector('[data-stock-action="fijar"]').disabled = vacio;
    return;
  }
  const unidadesInput = e.target.closest("[data-unidades]");
  if (unidadesInput) {
    const fila = unidadesInput.closest(".fila");
    const vacio = unidadesInput.value.trim() === "";
    const positivo = (Number(unidadesInput.value) || 0) > 0;
    fila.querySelector('[data-stock-action="sumar"]').disabled = !positivo;
    fila.querySelector('[data-stock-action="restar"]').disabled = !positivo;
    fila.querySelector('[data-stock-action="fijar"]').disabled = vacio;
  }
});

function leerComoDataUrl(archivo) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result);
    lector.onerror = () => rechazar(new Error("No se pudo leer la foto"));
    lector.readAsDataURL(archivo);
  });
}

// Fotos armadas desde la etiqueta, a la espera de "Guardar cambios" (por formulario)
const fotosDeEtiqueta = new WeakMap();

// Vista previa de la foto nueva en el editor
$("#productos-columnas").addEventListener("change", async (e) => {
  const foto = e.target.closest("[data-ed-foto]");
  if (foto && foto.files[0]) {
    const form = foto.closest("[data-editor]");
    fotosDeEtiqueta.delete(form); // una foto propia gana sobre la armada
    const miniatura = form.querySelector("[data-ed-thumb]");
    miniatura.src = URL.createObjectURL(foto.files[0]);
    miniatura.hidden = false;
    refrescarVistaPrevia(form);
    return;
  }

  // Etiqueta → foto del producto, armada en el navegador (ver etiqueta.js)
  const etiqueta = e.target.closest("[data-ed-etiqueta]");
  if (!etiqueta || !etiqueta.files[0]) return;
  const form = etiqueta.closest("[data-editor]");
  const aviso = form.querySelector("[data-ed-mensaje]");
  const miniatura = form.querySelector("[data-ed-thumb]");
  aviso.textContent = "Armando la foto con la etiqueta…";
  etiqueta.disabled = true;
  try {
    const blob = await window.MerlaEtiqueta.fotoDesdeEtiqueta(etiqueta.files[0]);
    fotosDeEtiqueta.set(form, new File([blob], "foto-etiqueta.jpg", { type: "image/jpeg" }));
    form.querySelector("[data-ed-foto]").value = "";
    miniatura.src = URL.createObjectURL(blob);
    miniatura.hidden = false;
    miniatura.classList.add("prod-thumb--grande");
    refrescarVistaPrevia(form);
    aviso.textContent = "✅ Foto lista. Revisala y tocá «Guardar cambios» para publicarla.";
  } catch (err) {
    aviso.textContent = `⚠️ ${err.message}`;
  } finally {
    etiqueta.disabled = false;
  }
});

// Guardar los datos editados de un producto
$("#productos-columnas").addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-editor]");
  if (!form) return;
  e.preventDefault();
  const boton = form.querySelector("button[type=submit]");
  const aviso = form.querySelector("[data-ed-mensaje]");
  const id = form.dataset.editor;
  boton.disabled = true;
  try {
    const cuerpo = { id };
    form.querySelectorAll("[data-ed]").forEach((c) => { cuerpo[c.dataset.ed] = c.value; });
    if (cuerpo.categoria === "__nueva") {
      cuerpo.categoria = form.querySelector("[data-cat-nueva-input]").value.trim();
      if (!cuerpo.categoria) throw new Error("Escribí el nombre de la nueva categoría");
    }
    const archivo = form.querySelector("[data-ed-foto]").files[0] || fotosDeEtiqueta.get(form);
    if (archivo) {
      if (archivo.size > 5 * 1024 * 1024) throw new Error("La foto supera los 5 MB");
      aviso.textContent = "Subiendo la foto…";
      const dataUrl = await leerComoDataUrl(archivo);
      const r = await api("/api/admin-imagen", {
        method: "POST",
        body: JSON.stringify({ nombre: cuerpo.nombre, dataUrl }),
      });
      cuerpo.imagen = r.url;
    }
    aviso.textContent = "Guardando…";
    await api("/api/admin-productos", { method: "PATCH", body: JSON.stringify(cuerpo) });
    invalidarPrecios(); // Precios también muestra el nombre
    await cargarProductos();
    const fila = $("#productos-columnas").querySelector(`[data-producto="${CSS.escape(id)}"]`);
    if (fila) fila.querySelector(".fila__dato").insertAdjacentHTML("beforeend", " · <b>✅ Guardado</b>");
  } catch (err) {
    aviso.textContent = `⚠️ ${err.message}`;
    boton.disabled = false;
  }
});

$("#productos-columnas").addEventListener("click", async (e) => {
  // Abrir / cerrar el editor de datos
  const editar = e.target.closest("[data-producto-editar]");
  const cerrar = e.target.closest("[data-editor-cerrar]");
  if (editar || cerrar) {
    const fila = (editar || cerrar).closest(".fila");
    const abierto = fila.querySelector("[data-editor]");
    if (abierto) abierto.remove();
    else {
      fila.insertAdjacentHTML("beforeend", formularioDatosProducto(productosPorId.get(editar.dataset.productoEditar)));
      asegurarPreciosVistaPrevia();
    }
    fila.classList.toggle("fila--editando", !abierto);
    return;
  }

  // Publicar / ocultar (interruptor). En vez de preguntar antes, se puede deshacer.
  const toggle = e.target.closest("[data-producto-toggle]");
  if (toggle) {
    const id = toggle.dataset.productoToggle;
    const publicar = toggle.dataset.activo !== "true";
    const nombre = (productosPorId.get(id) || {}).nombre || "El producto";
    const cambiar = (activo) => api("/api/admin-productos", { method: "PATCH", body: JSON.stringify({ id, activo }) });
    toggle.disabled = true;
    toggle.setAttribute("aria-checked", String(publicar)); // se mueve ya; si falla, vuelve
    try {
      await cambiar(publicar);
      await cargarProductos();
      avisar(publicar ? `${nombre} ya se ve en la tienda` : `${nombre} quedó oculto`, {
        accion: {
          texto: "Deshacer",
          fn: async () => {
            try { await cambiar(!publicar); await cargarProductos(); avisar("Listo, quedó como estaba", { tipo: "info" }); }
            catch (err) { avisar(err.message, { tipo: "error" }); }
          },
        },
      });
    } catch (err) {
      toggle.setAttribute("aria-checked", String(!publicar));
      avisar(err.message, { tipo: "error" });
      toggle.disabled = false;
    }
    return;
  }

  // Marcar / desmarcar "sin reposición" (muestra "Últimas N unidades" en la tienda)
  const desc = e.target.closest("[data-desc-toggle]");
  if (desc) {
    const marcar = desc.dataset.desc !== "true";
    desc.disabled = true;
    try {
      await api("/api/admin-productos", {
        method: "PATCH",
        body: JSON.stringify({ id: desc.dataset.descToggle, descontinuado: marcar }),
      });
      await cargarProductos();
      mensaje("#producto-message", marcar ? "✅ Marcado sin reposición." : "✅ Vuelve a reponerse.", true);
    } catch (err) {
      mensaje("#producto-message", `⚠️ ${err.message}`);
      desc.disabled = false;
    }
    return;
  }

  // Eliminar producto (y sus presentaciones)
  const borrar = e.target.closest("[data-producto-eliminar]");
  if (borrar) {
    const fila = borrar.closest(".fila");
    const nombre = fila.querySelector("strong").textContent;
    if (!await confirmar(`¿Eliminar "${nombre}" definitivamente? No se puede deshacer.`)) return;
    borrar.disabled = true;
    try {
      await api(`/api/admin-productos?id=${encodeURIComponent(borrar.dataset.productoEliminar)}`, { method: "DELETE" });
      invalidarPrecios(); // que Precios deje de mostrarlo
      await cargarProductos();
      mensaje("#producto-message", `✅ "${nombre}" eliminado.`, true);
    } catch (err) {
      mensaje("#producto-message", `⚠️ ${err.message}`);
      borrar.disabled = false;
    }
    return;
  }

  // Sumar / fijar stock (por gramos de café, o directo en unidades)
  const boton = e.target.closest("[data-stock-action]");
  if (!boton) return;
  const fila = boton.closest(".fila");
  const esSimple = fila.dataset.filaTipo === "simple";
  const accion = boton.dataset.stockAction;
  const nombre = fila.querySelector("strong").textContent;

  let unidades, cuerpo, pregunta;
  if (esSimple) {
    unidades = Math.max(0, Math.floor(Number(fila.querySelector("[data-unidades]").value) || 0));
    cuerpo = { producto_id: fila.dataset.producto, unidades, accion };
    pregunta = accion === "sumar" ? `¿Sumar ${unidades} unidades al stock de ${nombre}?`
      : accion === "restar" ? `¿Restar ${unidades} unidades del stock de ${nombre}?`
      : `¿Reemplazar el stock de ${nombre} por ${unidades} unidades?`;
  } else {
    const gramos = Number(fila.querySelector("[data-gramos]").value) || 0;
    unidades = Math.floor(gramos / gramosPorUnidad);
    cuerpo = { producto_id: fila.dataset.producto, gramos, accion };
    pregunta = accion === "sumar" ? `¿Sumar ${unidades} bags (${gramos} g) al stock de ${nombre}?`
      : accion === "restar" ? `¿Restar ${unidades} bags (${gramos} g) del stock de ${nombre}?`
      : `¿Reemplazar el stock de ${nombre} por ${unidades} bags (${gramos} g)?`;
  }
  if (!await confirmar(pregunta)) return;

  fila.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const r = await api("/api/admin-stock", { method: "POST", body: JSON.stringify(cuerpo) });
    fila.querySelector("[data-stock-de]").textContent = r.stock;
    pintarStock(fila, r.stock);
    if (esSimple) {
      fila.querySelector("[data-unidades]").value = "";
    } else {
      fila.querySelector("[data-gramos]").value = "";
      fila.querySelector("[data-preview]").textContent = "= 0 bags";
    }
    fila.querySelectorAll("button").forEach((b) => (b.disabled = false));
    fila.querySelector('[data-stock-action="sumar"]').disabled = true;
    fila.querySelector('[data-stock-action="restar"]').disabled = true;
    fila.querySelector('[data-stock-action="fijar"]').disabled = true;
    mensaje("#producto-message", `✅ ${nombre}: stock actualizado a ${r.stock} ${esSimple ? "unidades" : "bags"}`, true);
  } catch (err) {
    mensaje("#producto-message", `⚠️ ${err.message}`);
    fila.querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
});

// ===== Precios: productos, insumos y configuración =====
// Los números sensibles (insumos, costos, márgenes) viven en la base y solo
// llegan al panel autenticado. Acá todo se guarda solo y se recalcula al
// instante: cada café tiene su propio precio y su margen real; no existe un
// margen objetivo global.
let cfgPrecios = null;    // configuración global (gramos por bag, pack, insumos sumados)
let insumosCache = [];
let preciosCache = [];
let precioAbierto = null; // café en edición (uno a la vez)

const MARGEN_BAJO = 25; // % debajo del cual avisamos
const MARGEN_ALTO = 65; // % arriba del cual avisamos

// cfg con los insumos vivos del panel: al editar un insumo no hace falta
// esperar al servidor para ver los costos nuevos.
function cfgLocal() {
  if (!cfgPrecios) return null;
  if (!insumosCache.length) return cfgPrecios;
  const suma = (campo) =>
    Math.round(insumosCache.reduce((t, i) => t + (Number(i.costo) || 0) * (Number(i[campo]) || 0), 0) * 100) / 100;
  return { ...cfgPrecios, fijoUnidad: suma("cant_unidad"), fijoPack: suma("cant_pack") };
}

// Toast: confirma sin interrumpir (guardados, recálculos). Ahora es el aviso
// flotante general; "✅"/"⚠️" al principio eligen el tipo.
function toast(texto) {
  const t = String(texto || "");
  avisar(t.replace(/^(✅|⚠️)\s*/, ""), { tipo: t.startsWith("⚠️") ? "error" : "ok" });
}

// Indicador chico de estado (Guardando… / ✓ Guardado) al lado del campo
function ponerEstado(contenedor, texto, ok = false) {
  const el = contenedor.querySelector("[data-estado]");
  if (!el) return;
  el.textContent = texto;
  el.classList.toggle("px-estado--ok", ok);
  if (ok) setTimeout(() => { if (el.textContent === texto) el.textContent = ""; }, 2500);
}

function badgeMargen(margen) {
  if (margen == null) return "";
  if (margen < MARGEN_BAJO) return ` <span class="px-badge px-badge--bajo">⚠️ Margen bajo</span>`;
  if (margen > MARGEN_ALTO) return ` <span class="px-badge px-badge--alto">💰 Margen alto</span>`;
  return "";
}

// El costo puede estar tipeado por kilo o por cuarto: siempre lo pasamos a kilo
function costoKgDe(fila) {
  const v = Number(fila.querySelector("[data-costo]").value) || 0;
  const cuarto = fila.querySelector('[data-modo-costo="cuarto"]')?.classList.contains("px-chip--activo");
  return cuarto ? v * 4 : v;
}

// Precio sugerido: el que mantiene el margen actual del café con el costo
// tipeado. Si el café todavía no tiene precio, propone un 50% como punto de
// partida (después cada café lleva el margen que quieras).
function sugeridoDe(p, cfg, costoKg) {
  const total = costoUnidad(costoKg, cfg);
  if (!(total > 0)) return null;
  let margen = null;
  if (p && p.precio && p.costo_kg != null) margen = margenUnidadReal(Number(p.costo_kg), p.precio, cfg);
  const usable = margen != null && margen >= 5 && margen <= 90;
  const objetivo = usable ? margen : 50;
  return {
    precio: redondearPrecio(total / (1 - objetivo / 100), 50),
    nota: usable ? `mantiene tu margen de ${Math.round(objetivo)}%` : "punto de partida (50%)",
  };
}

// Margen actual de cada café con la config vigente. Se toma ANTES de aplicar
// un cambio de costos, para poder recuperar ese margen al recalcular precios.
function margenesActuales() {
  const cfg = cfgLocal();
  const mapa = {};
  for (const p of preciosCache) {
    if (p.costo_kg != null && p.precio) mapa[p.id] = margenUnidadReal(Number(p.costo_kg), p.precio, cfg);
  }
  return mapa;
}

// Propuesta de precios pendiente de aceptar. Guarda los márgenes que tenía
// cada café ANTES del primer cambio de costos, así aunque toques varios
// insumos seguidos la propuesta siempre apunta a recuperar esos márgenes.
let propuestaPendiente = null;

// Qué precio necesitaría cada café para recuperar su margen previo:
// precio nuevo = costo nuevo ÷ (1 − margen), redondeado a $50.
function calcularPropuesta(margenes) {
  const cfg = cfgLocal();
  const items = [];
  for (const p of preciosCache) {
    const margen = margenes[p.id];
    if (p.costo_kg == null || !p.precio || margen == null || margen < 5 || margen > 90) continue;
    const nuevo = redondearPrecio(costoUnidad(Number(p.costo_kg), cfg) / (1 - margen / 100), 50);
    if (nuevo > 0 && nuevo !== p.precio) items.push({ id: p.id, nombre: p.nombre, antes: p.precio, despues: nuevo });
  }
  return items;
}

// Después de cualquier cambio de costos (insumo, gramos): refresca la vista y
// arma la propuesta de precios. NUNCA se aplica sola: se acepta con un botón.
function aplicarCambioDeCostos(margenes) {
  const base = propuestaPendiente ? propuestaPendiente.margenes : margenes;
  const items = calcularPropuesta(base);
  propuestaPendiente = items.length ? { margenes: base, items } : null;
  renderPrecios();
  actualizarTotalesInsumos();
  toast(items.length
    ? "Todos los costos fueron recalculados. Revisá los precios sugeridos."
    : "Todos los costos fueron recalculados.");
}

async function aplicarPropuesta(boton) {
  if (!propuestaPendiente) return;
  boton.disabled = true;
  const items = calcularPropuesta(propuestaPendiente.margenes);
  let cambios = 0;
  for (const it of items) {
    const p = preciosCache.find((x) => x.id === it.id);
    try {
      const r = await api("/api/admin-precios", {
        method: "POST",
        body: JSON.stringify({ producto_id: p.id, costo_kg: Number(p.costo_kg), precio: it.despues }),
      });
      Object.assign(p, { costo_kg: r.costo_kg, precio: r.precio, precioPack: r.precioPack });
      cambios++;
    } catch (err) {
      toast(`⚠️ ${p.nombre}: ${err.message}`);
    }
  }
  propuestaPendiente = null;
  renderPrecios();
  if (cambios) toast(`${cambios} precio${cambios > 1 ? "s" : ""} actualizado${cambios > 1 ? "s" : ""}.`);
}

function editorProducto(p) {
  return `<div class="px-editor">
      <div class="px-paso">
        <span class="px-paso__label">Costo del café</span>
        <div class="px-paso__control">
          <div class="px-modo">
            <button type="button" class="px-chip px-chip--activo" data-modo-costo="kilo">por kilo</button>
            <button type="button" class="px-chip" data-modo-costo="cuarto">por ¼ (250 g)</button>
          </div>
          <input type="number" min="0" step="1" inputmode="numeric" placeholder="68000"
                 value="${p.costo_kg != null ? Math.round(p.costo_kg) : ""}" data-costo aria-label="Costo del café por kilo">
        </div>
      </div>
      <div class="px-calculo" data-calculo></div>
      <div class="px-paso">
        <span class="px-paso__label">Precio final (unidad)</span>
        <div class="px-paso__control">
          <input type="number" min="0" step="1" inputmode="numeric" placeholder="0"
                 value="${p.precio != null ? p.precio : ""}" data-precio aria-label="Precio final de la unidad">
          <button type="button" class="px-btn-sec" data-redondear title="Redondear a múltiplos de $50">Redondear</button>
        </div>
      </div>
      ${p.precioPack == null ? "" : `<div class="px-paso">
        <span class="px-paso__label">Precio final (pack x${cfgLocal().packUnidades})</span>
        <div class="px-paso__control">
          <input type="number" min="0" step="1" inputmode="numeric" placeholder="0"
                 value="${p.precioPack}" data-precio-pack aria-label="Precio final del pack">
          <button type="button" class="px-btn-sec" data-redondear-pack title="Redondear a múltiplos de $50">Redondear</button>
        </div>
        <span class="px-nota">Al cambiar el precio de la unidad se propone solo con el ${cfgLocal().packDescuento}% OFF, redondeado; podés escribir otro.</span>
      </div>`}
      <p class="px-resultado" data-resultado></p>
      <div class="px-editor__acciones">
        <button type="button" class="px-btn" data-precio-action>Guardar</button>
      </div>
    </div>`;
}

// Editor de un producto simple: sin fórmula, un único campo de precio
function editorProductoSimple(p) {
  return `<div class="px-editor">
      <div class="px-paso">
        <span class="px-paso__label">Costo por unidad <small>(opcional)</small></span>
        <div class="px-paso__control">
          <input type="number" min="0" step="1" inputmode="numeric" placeholder="0"
                 value="${p.costo != null ? p.costo : ""}" data-costo-simple aria-label="Costo por unidad">
        </div>
      </div>
      <div class="px-paso">
        <span class="px-paso__label">Precio de venta</span>
        <div class="px-paso__control">
          <input type="number" min="0" step="1" inputmode="numeric" placeholder="0"
                 value="${p.precio != null ? p.precio : ""}" data-precio-simple aria-label="Precio de venta">
        </div>
      </div>
      <p class="px-resultado" data-resultado-simple></p>
      <div class="px-editor__acciones">
        <button type="button" class="px-btn" data-precio-simple-action>Guardar</button>
      </div>
    </div>`;
}

function filaProductoSimple(p) {
  const abierto = p.id === precioAbierto;
  const margen = p.costo != null && p.precio ? margenSimple(p.costo, p.precio) : null;
  return `<article class="px-prod px-prod--simple${abierto ? " px-prod--abierto" : ""}${p.activo ? "" : " px-prod--inactivo"}" data-producto="${escapar(p.id)}">
      <div class="px-prod__linea">
        <span class="px-prod__nombre">${escapar(p.nombre || p.id)}${p.activo ? "" : ` <small>oculto</small>`}</span>
        <span class="px-num">${p.costo != null ? formato.format(p.costo) : "—"}</span>
        <span class="px-num px-num--precio">${p.precio != null ? formato.format(p.precio) : "—"}</span>
        <span class="px-num">—</span>
        <span class="px-margen">${margen != null ? `<b>${Math.round(margen)}%</b>` : "—"}${badgeMargen(margen)}</span>
        <button class="px-btn-sec px-editar" data-editar="${escapar(p.id)}">${abierto ? "Cerrar" : "Editar"}</button>
      </div>
      ${abierto ? editorProductoSimple(p) : ""}
    </article>`;
}

function filaProducto(p, cfg) {
  if (p.tipo === "simple") return filaProductoSimple(p);
  const costoKg = p.costo_kg != null ? Number(p.costo_kg) : null;
  const costoU = costoKg != null ? Math.round(costoUnidad(costoKg, cfg)) : null;
  const margen = costoKg != null && p.precio ? margenUnidadReal(costoKg, p.precio, cfg) : null;
  const abierto = p.id === precioAbierto;
  return `<article class="px-prod${abierto ? " px-prod--abierto" : ""}${p.activo ? "" : " px-prod--inactivo"}" data-producto="${escapar(p.id)}">
      <div class="px-prod__linea">
        <span class="px-prod__nombre">${escapar(p.nombre || p.id)}${p.activo ? "" : ` <small>oculto</small>`}</span>
        <span class="px-num">${costoU != null ? formato.format(costoU) : "—"}</span>
        <span class="px-num px-num--precio">${p.precio != null ? formato.format(p.precio) : "—"}</span>
        <span class="px-num">${p.precioPack != null ? formato.format(p.precioPack) : "—"}</span>
        <span class="px-margen">${margen != null ? `<b>${Math.round(margen)}%</b>` : "—"}${badgeMargen(margen)}</span>
        <button class="px-btn-sec px-editar" data-editar="${escapar(p.id)}">${abierto ? "Cerrar" : "Editar"}</button>
      </div>
      ${abierto ? editorProducto(p) : ""}
    </article>`;
}

// Guarda lo tipeado en el editor abierto antes de re-renderizar (los insumos
// pueden cambiar mientras se edita un café y no queremos pisar nada)
function estadoEditorAbierto() {
  const fila = $("#precios").querySelector(".px-prod--abierto");
  if (!fila) return null;
  if (fila.classList.contains("px-prod--simple")) {
    const precio = fila.querySelector("[data-precio-simple]");
    const costo = fila.querySelector("[data-costo-simple]");
    return precio ? { id: fila.dataset.producto, simple: true, precio: precio.value, costo: costo ? costo.value : "" } : null;
  }
  const pack = fila.querySelector("[data-precio-pack]");
  return {
    id: fila.dataset.producto,
    costo: fila.querySelector("[data-costo]").value,
    precio: fila.querySelector("[data-precio]").value,
    pack: pack ? pack.value : null,
    packTocado: pack ? pack.dataset.tocado : null,
    cuarto: fila.querySelector('[data-modo-costo="cuarto"]')?.classList.contains("px-chip--activo") || false,
  };
}

function renderPrecios() {
  const c = $("#precios");
  const cfg = cfgLocal();
  if (!cfg) return;
  if (!preciosCache.length) {
    c.innerHTML = `<div class="vacio">No hay productos.</div>`;
    return;
  }
  const estado = estadoEditorAbierto();
  const banner = !propuestaPendiente ? "" : `<div class="px-banner">
      <div class="px-banner__info">
        <strong>Los costos cambiaron.</strong>
        <span>Para que cada café mantenga su margen, los precios quedarían así:</span>
        <ul>${propuestaPendiente.items.map((i) =>
          `<li>${escapar(i.nombre)}: ${formato.format(i.antes)} → <b>${formato.format(i.despues)}</b></li>`).join("")}</ul>
      </div>
      <div class="px-banner__acciones">
        <button type="button" class="px-btn-sec" data-propuesta="descartar">Mantener como están</button>
        <button type="button" class="px-btn" data-propuesta="aplicar">Actualizar precios</button>
      </div>
    </div>`;
  const cafes = preciosCache.filter((p) => p.tipo !== "simple");
  const cafe14 = preciosCache.filter((p) => p.tipo === "simple" && p.categoria === "cafe_bolsa");
  const merch = preciosCache.filter((p) => p.tipo === "simple" && p.categoria !== "cafe_bolsa");
  const grupo = (titulo, lista, vacioTexto) => `<h4 class="px-grupo__titulo">${titulo}</h4>` +
    (lista.length ? lista.map((p) => filaProducto(p, cfg)).join("") : `<div class="vacio">${vacioTexto}</div>`);

  c.innerHTML = banner + `<div class="px-productos__head">
      <span>Producto</span><span>Costo</span><span>Unidad</span><span>Pack x${cfg.packUnidades}</span><span>Margen</span><span></span>
    </div>`
    + grupo("☕ Drip bags", cafes, "No hay drip bags todavía.")
    + grupo("🛍️ Café en bolsa (1/4)", cafe14, "No hay café en bolsa todavía.")
    + grupo("🏷️ Tazas y otros", merch, "No hay tazas ni otros productos todavía.");

  const abierta = c.querySelector(".px-prod--abierto");
  if (!abierta) return;

  if (abierta.classList.contains("px-prod--simple")) {
    if (estado && estado.simple && estado.id === abierta.dataset.producto) {
      abierta.querySelector("[data-precio-simple]").value = estado.precio;
      const costo = abierta.querySelector("[data-costo-simple]");
      if (costo && estado.costo != null) costo.value = estado.costo;
    }
    refrescarEditorSimple(abierta);
    return;
  }

  if (estado && !estado.simple && estado.id === abierta.dataset.producto) {
    abierta.querySelector("[data-costo]").value = estado.costo;
    abierta.querySelector("[data-precio]").value = estado.precio;
    const pack = abierta.querySelector("[data-precio-pack]");
    if (pack && estado.pack != null) {
      pack.value = estado.pack;
      if (estado.packTocado) pack.dataset.tocado = estado.packTocado;
    }
    if (estado.cuarto) {
      abierta.querySelectorAll("[data-modo-costo]").forEach((b) =>
        b.classList.toggle("px-chip--activo", b.dataset.modoCosto === "cuarto"));
    }
  }
  refrescarEditor(abierta);
}

// Desglose vivo del editor: café → insumos → costo total → sugerido → final
function refrescarEditor(fila) {
  const cfg = cfgLocal();
  const p = preciosCache.find((x) => x.id === fila.dataset.producto);
  const costoKg = costoKgDe(fila);
  const calc = fila.querySelector("[data-calculo]");
  const resultado = fila.querySelector("[data-resultado]");
  if (!(costoKg > 0)) {
    calc.innerHTML = `<p class="px-nota">Cargá el costo del café para ver el desglose.</p>`;
    resultado.textContent = "";
    return;
  }

  const cafe = costoCafePorUnidad(costoKg, cfg);
  const total = costoUnidad(costoKg, cfg);
  const sug = sugeridoDe(p, cfg, costoKg);
  calc.innerHTML = `
      <div class="px-calculo__fila"><span>Café por drip (${cfg.gramosPorBag} g)</span><b>${formato.format(Math.round(cafe))}</b></div>
      <div class="px-calculo__fila"><span>+ Insumos por unidad</span><b>${formato.format(Math.round(cfg.fijoUnidad))}</b></div>
      <div class="px-calculo__fila px-calculo__fila--total"><span>Costo total por unidad</span><b>${formato.format(Math.round(total))}</b></div>
      ${sug ? `<div class="px-calculo__fila px-calculo__fila--sugerido"><span>Precio sugerido <small>(${sug.nota})</small></span>
        <span><b>${formato.format(sug.precio)}</b><button type="button" class="px-usar" data-usar-sugerido="${sug.precio}">Usar</button></span></div>` : ""}`;

  const precio = Number(fila.querySelector("[data-precio]").value) || 0;
  if (!(precio > 0)) {
    resultado.innerHTML = `<span class="px-nota">Escribí el precio final o usá el sugerido.</span>`;
    return;
  }
  if (precio < total) {
    resultado.innerHTML = `<span class="px-alerta">⚠️ Perdés plata: el precio está por debajo del costo (${formato.format(Math.round(total))}).</span>`;
    return;
  }
  const margen = margenUnidadReal(costoKg, precio, cfg);
  const campoPack = fila.querySelector("[data-precio-pack]");
  const pack = campoPack ? Number(campoPack.value) || 0 : precioPack(precio, cfg);
  if (campoPack && pack > 0 && pack < costoPack(costoKg, cfg)) {
    resultado.innerHTML = `<span class="px-alerta">⚠️ El pack está por debajo de su costo (${formato.format(Math.round(costoPack(costoKg, cfg)))}).</span>`;
    return;
  }
  const off = pack > 0 ? Math.round((1 - pack / (precio * cfg.packUnidades)) * 100) : null;
  resultado.innerHTML = `Margen real <b>${margen}%</b>${badgeMargen(margen)}` + (pack > 0
    ? ` · Pack x${cfg.packUnidades} <b>${formato.format(pack)}</b> <small>(margen ${margenPack(costoKg, pack, cfg)}% · ${off}% OFF vs sueltas)</small>`
    : "");
}

async function guardarPrecio(fila, boton) {
  const p = preciosCache.find((x) => x.id === fila.dataset.producto);
  const costoKg = costoKgDe(fila);
  const precio = Number(fila.querySelector("[data-precio]").value) || 0;
  const campoPack = fila.querySelector("[data-precio-pack]");
  const pack = campoPack ? Number(campoPack.value) || 0 : 0;
  if (!(costoKg > 0) || !(precio > 0) || precio < costoUnidad(costoKg, cfgLocal()) ||
      (pack > 0 && pack < costoPack(costoKg, cfgLocal()))) {
    refrescarEditor(fila); // el desglose ya explica qué falta o qué está mal
    return;
  }
  boton.disabled = true;
  try {
    const r = await api("/api/admin-precios", {
      method: "POST",
      body: JSON.stringify({ producto_id: p.id, costo_kg: costoKg, precio, precio_pack: pack || undefined }),
    });
    Object.assign(p, { costo_kg: r.costo_kg, precio: r.precio, precioPack: r.precioPack });
    // Si había una propuesta pendiente, este café ya eligió su precio a mano
    if (propuestaPendiente) {
      delete propuestaPendiente.margenes[p.id];
      const items = calcularPropuesta(propuestaPendiente.margenes);
      propuestaPendiente = items.length ? { margenes: propuestaPendiente.margenes, items } : null;
    }
    precioAbierto = null;
    renderPrecios();
    toast(`${p.nombre}: precio actualizado.`);
  } catch (err) {
    const resultado = fila.querySelector("[data-resultado]");
    if (resultado) resultado.innerHTML = `<span class="px-alerta">⚠️ ${escapar(err.message)}</span>`;
    boton.disabled = false;
  }
}

// Guarda el precio de un producto simple: sin costo, sin pack, sin margen
// Desglose vivo del editor simple: muestra el margen (o avisa si el precio
// queda por debajo del costo). El costo es opcional: sin costo, no hay margen.
function refrescarEditorSimple(fila) {
  const resultado = fila.querySelector("[data-resultado-simple]");
  if (!resultado) return;
  const costo = Number(fila.querySelector("[data-costo-simple]")?.value) || 0;
  const precio = Number(fila.querySelector("[data-precio-simple]").value) || 0;
  if (!(precio > 0)) { resultado.innerHTML = `<span class="px-nota">Escribí el precio de venta.</span>`; return; }
  if (!(costo > 0)) { resultado.innerHTML = `<span class="px-nota">Cargá el costo para ver el margen (opcional).</span>`; return; }
  if (precio < costo) {
    resultado.innerHTML = `<span class="px-alerta">⚠️ Perdés plata: el precio está por debajo del costo (${formato.format(costo)}).</span>`;
    return;
  }
  const margen = margenSimple(costo, precio);
  resultado.innerHTML = `Margen real <b>${margen}%</b>${badgeMargen(margen)}`;
}

async function guardarPrecioSimple(fila, boton) {
  const p = preciosCache.find((x) => x.id === fila.dataset.producto);
  const precio = Number(fila.querySelector("[data-precio-simple]").value) || 0;
  const costoInput = fila.querySelector("[data-costo-simple]");
  const costoStr = costoInput ? costoInput.value.trim() : "";
  const costo = costoStr === "" ? 0 : Number(costoStr) || 0;
  const resultado = fila.querySelector("[data-resultado-simple]");
  if (!(precio > 0)) {
    if (resultado) resultado.innerHTML = `<span class="px-alerta">⚠️ Ingresá un precio mayor a 0.</span>`;
    return;
  }
  if (costo > 0 && precio < costo) {
    if (resultado) resultado.innerHTML = `<span class="px-alerta">⚠️ El precio está por debajo del costo (${formato.format(costo)}).</span>`;
    return;
  }
  boton.disabled = true;
  try {
    const r = await api("/api/admin-precios", {
      method: "POST",
      // costo "" borra el costo (vuelve a sin margen); un número lo guarda
      body: JSON.stringify({ producto_id: p.id, precio, costo: costoStr }),
    });
    Object.assign(p, { precio: r.precio, costo: r.costo });
    precioAbierto = null;
    renderPrecios();
    toast(`${p.nombre}: precio actualizado.`);
  } catch (err) {
    if (resultado) resultado.innerHTML = `<span class="px-alerta">⚠️ ${escapar(err.message)}</span>`;
    boton.disabled = false;
  }
}

$("#precios").addEventListener("click", async (e) => {
  const fila = e.target.closest(".px-prod");

  const propuesta = e.target.closest("[data-propuesta]");
  if (propuesta) {
    if (propuesta.dataset.propuesta === "aplicar") {
      await aplicarPropuesta(propuesta);
    } else {
      propuestaPendiente = null;
      renderPrecios();
    }
    return;
  }

  const modo = e.target.closest("[data-modo-costo]");
  if (modo && fila && !modo.classList.contains("px-chip--activo")) {
    const inp = fila.querySelector("[data-costo]");
    const v = Number(inp.value) || 0;
    if (v) inp.value = modo.dataset.modoCosto === "cuarto" ? Math.round(v / 4) : Math.round(v * 4);
    fila.querySelectorAll("[data-modo-costo]").forEach((x) => x.classList.toggle("px-chip--activo", x === modo));
    refrescarEditor(fila);
    return;
  }

  // Si el pack no fue tocado a mano, sigue al precio de la unidad
  const proponerPack = () => {
    const campoPack = fila.querySelector("[data-precio-pack]");
    if (!campoPack || campoPack.dataset.tocado) return;
    const precio = Number(fila.querySelector("[data-precio]").value) || 0;
    campoPack.value = precio > 0 ? precioPack(precio, cfgLocal()) : "";
  };

  const usar = e.target.closest("[data-usar-sugerido]");
  if (usar && fila) {
    fila.querySelector("[data-precio]").value = usar.dataset.usarSugerido;
    proponerPack();
    refrescarEditor(fila);
    return;
  }

  const redondear = e.target.closest("[data-redondear]");
  if (redondear && fila) {
    const campo = fila.querySelector("[data-precio]");
    const actual = Number(campo.value) || 0;
    if (actual) {
      campo.value = redondearPrecio(actual, 50);
      proponerPack();
      refrescarEditor(fila);
    }
    return;
  }

  const redondearPack = e.target.closest("[data-redondear-pack]");
  if (redondearPack && fila) {
    const campo = fila.querySelector("[data-precio-pack]");
    const actual = Number(campo.value) || 0;
    if (actual) {
      campo.value = redondearPrecio(actual, 50);
      campo.dataset.tocado = "1";
      refrescarEditor(fila);
    }
    return;
  }

  const editar = e.target.closest("[data-editar]");
  if (editar) {
    precioAbierto = precioAbierto === editar.dataset.editar ? null : editar.dataset.editar;
    renderPrecios();
    return;
  }

  const guardar = e.target.closest("[data-precio-action]");
  if (guardar && fila) await guardarPrecio(fila, guardar);

  const guardarSimple = e.target.closest("[data-precio-simple-action]");
  if (guardarSimple && fila) await guardarPrecioSimple(fila, guardarSimple);
});

$("#precios").addEventListener("input", (e) => {
  const fila = e.target.closest(".px-prod--abierto");
  if (!fila) return;
  if (fila.classList.contains("px-prod--simple")) { refrescarEditorSimple(fila); return; }
  // El pack sigue al precio de la unidad (con su % OFF, redondeado) hasta que
  // se lo toque a mano; ahí deja de proponerse solo.
  const campoPack = fila.querySelector("[data-precio-pack]");
  if (campoPack) {
    if (e.target === campoPack) {
      campoPack.dataset.tocado = "1";
    } else if (e.target.matches("[data-precio]") && !campoPack.dataset.tocado) {
      const precio = Number(e.target.value) || 0;
      campoPack.value = precio > 0 ? precioPack(precio, cfgLocal()) : "";
    }
  }
  refrescarEditor(fila);
});

async function cargarPrecios() {
  esqueletoSiVacio("#precios", 4, "baja");
  esqueletoSiVacio("#insumos", 3, "baja");
  try {
    const [dataPrecios, dataConfig] = await Promise.all([
      api("/api/admin-precios"),
      api("/api/admin-config"),
    ]);
    cfgPrecios = dataConfig.cfg;
    insumosCache = dataConfig.insumos;
    preciosCache = dataPrecios.productos;
    renderPrecios();
    renderInsumos();
    $("#cfg-gramos").value = cfgPrecios.gramosPorBag;
    $("#cfg-pack-desc").value = cfgPrecios.packDescuento;
    if ($("#cfg-redondeo-transf")) {
      const red = Number(cfgPrecios.redondeoTransferencia) || 10;
      $("#cfg-redondeo-transf").value = String(red);
      CONFIG.transferencia.redondeo = red;
    }
    $("#cfg-comision-mp").value = cfgPrecios.comisionMp != null ? cfgPrecios.comisionMp : 0;
    renderComisionesMp();
    const metodosCargados = Object.values(cfgPrecios.comisionMpMetodos || {}).filter((v) => Number(v) > 0).length;
    const hayPromedio = Number(cfgPrecios.comisionMp) > 0;
    mensaje("#mp-estado",
      hayPromedio || metodosCargados
        ? `✅ ${metodosCargados} método${metodosCargados === 1 ? "" : "s"} con comisión propia${hayPromedio ? `, promedio ${cfgPrecios.comisionMp}%` : ""}.`
        : "⚠️ Sin comisiones cargadas: Insights muestra la contribución sin descontar lo que se lleva Mercado Pago.",
      hayPromedio || metodosCargados > 0);
    $("#cfg-peso-drip").value = cfgPrecios.pesoDripBagG;
    $("#cfg-peso-cafe14").value = cfgPrecios.pesoCafeBolsaG;
    $("#cfg-peso-merch").value = cfgPrecios.pesoMerchG;
    if ($("#cfg-peso-caja")) $("#cfg-peso-caja").value = cfgPrecios.pesoCajaG != null ? cfgPrecios.pesoCajaG : 80;
    if ($("#cfg-envio-local-precio")) $("#cfg-envio-local-precio").value = cfgPrecios.envioLocalPrecio != null ? cfgPrecios.envioLocalPrecio : 1500;
    if ($("#cfg-envio-gratis")) $("#cfg-envio-gratis").value = cfgPrecios.envioGratisDesde != null ? cfgPrecios.envioGratisDesde : 0;
    proveedoresEnvioCache = dataConfig.proveedoresEnvio || {};
    renderProveedoresEnvio();
    renderTarifaAndreani(dataConfig.tarifasAndreani);
    mensaje("#precio-message", dataConfig.desdeLaBase ? "" : "⚠️ Falta correr supabase/migracion-insumos.sql: mientras tanto se usan los valores anteriores y los insumos no se pueden editar.");
    cargarTransportistas(); // no frena la carga de Precios si falla
  } catch (err) {
    mensaje("#precio-message", `⚠️ ${err.message}`);
  }
}

// ===== APIs de envío =====
// Cada una cotiza solo si tiene credenciales (`conectado`) Y está prendida acá
// (`activo`). Apagarla no borra los secretos: se deja de consultar y las
// opciones que había dado dejan de poder cobrarse.
const PROVEEDORES_ENVIO = {
  local: { nombre: "Envío en La Plata", clave: "envio_local", falta: "" },
  zipnova: { nombre: "Zipnova", clave: "envio_zipnova", falta: "ZIPNOVA_TOKEN, ZIPNOVA_SECRET y ZIPNOVA_ACCOUNT_ID" },
  andreani: { nombre: "Andreani", clave: "envio_andreani", falta: "ANDREANI_USUARIO, ANDREANI_PASSWORD, ANDREANI_CLIENTE, ANDREANI_SUCURSAL_ORIGEN y algún ANDREANI_CONTRATO_*" },
  paqar: { nombre: "Paqar", clave: "envio_paqar", falta: "PAQAR_USER_TOKEN, PAQAR_PASSWORD_TOKEN, PAQAR_CUSTOMER_ID y PAQAR_CP_ORIGEN" },
  tabla: { nombre: "Andreani (tarifa propia)", clave: "envio_tabla", falta: "" },
};

// Tarifa propia de Andreani: 4 zonas × 3 cajas × sucursal/domicilio. Cada celda
// es una clave de `configuracion` (tarifa_<zona>_<caja>_<tipo>) y se guarda sola
// con el autoguardado de `.px-config input[data-clave]`.
const ZONAS_ANDREANI = [
  ["z1", "Zona 1 · AMBA", "CABA y Gran Buenos Aires (CP 1000 a 1999)"],
  ["z2", "Zona 2 · Centro", "Resto de Buenos Aires, Córdoba, Santa Fe, Entre Ríos, La Pampa"],
  ["z3", "Zona 3", "Cuyo, Neuquén, Río Negro, NOA (menos Salta y Jujuy) y NEA"],
  ["z4", "Zona 4 · Lejana", "Salta, Jujuy, Chubut, Santa Cruz, Tierra del Fuego"],
];
const CAJAS_ANDREANI = [
  ["chica", "Caja chica", "hasta 600 g (unas 26 drip bags)"],
  ["mediana", "Caja mediana", "hasta 1,8 kg"],
  ["grande", "Caja grande", "más de 1,8 kg"],
];

function renderTarifaAndreani(tarifas) {
  const t = tarifas || {};
  const cab = CAJAS_ANDREANI.map(([, nombre, nota]) => `<th colspan="2">${nombre}<small>${nota}</small></th>`).join("");
  const sub = CAJAS_ANDREANI.map(() => "<th>Sucursal</th><th>Domicilio</th>").join("");
  const filas = ZONAS_ANDREANI.map(([zona, nombre, nota]) => {
    const celdas = CAJAS_ANDREANI.map(([caja]) => ["sucursal", "domicilio"].map((tipo) => {
      const v = ((t[zona] || {})[caja] || {})[tipo];
      return `<td><input data-clave="tarifa_${zona}_${caja}_${tipo}" type="number" min="0" step="10" inputmode="numeric" value="${v != null ? escapar(v) : ""}" aria-label="${escapar(`${nombre}, ${caja}, a ${tipo}`)}"></td>`;
    }).join("")).join("");
    return `<tr><th scope="row">${nombre}<small>${nota}</small></th>${celdas}</tr>`;
  }).join("");
  $("#tarifa-andreani").innerHTML = `<table class="tarifa">
      <thead><tr><th rowspan="2">Zona</th>${cab}</tr><tr>${sub}</tr></thead>
      <tbody>${filas}</tbody>
    </table>`;
}

let proveedoresEnvioCache = {};

function renderProveedoresEnvio() {
  const entradas = Object.entries(proveedoresEnvioCache).filter(([id]) => PROVEEDORES_ENVIO[id]);
  $("#proveedores-envio").innerHTML = entradas.map(([id, estado]) => {
    const meta = PROVEEDORES_ENVIO[id];
    const cotiza = estado.conectado && estado.activo;
    const nota = !estado.conectado ? "sin credenciales" : estado.activo ? "cotizando" : "apagada";
    return `<label class="transportista${cotiza ? " transportista--activo" : ""}">
        <input type="checkbox" data-proveedor="${escapar(id)}" ${estado.activo ? "checked" : ""}>
        <span class="transportista__nombre">${escapar(meta.nombre)}</span>
        <span class="transportista__visto">${nota}</span>
      </label>`;
  }).join("");

  const cotizando = entradas.filter(([, e]) => e.conectado && e.activo).map(([id]) => PROVEEDORES_ENVIO[id].nombre);
  const sinConectar = entradas.filter(([, e]) => !e.conectado).map(([id]) => `${PROVEEDORES_ENVIO[id].nombre} (faltan ${PROVEEDORES_ENVIO[id].falta})`);
  mensaje("#zipnova-estado",
    cotizando.length
      ? `✅ Cotizando con ${cotizando.join(" y ")}.${sinConectar.length ? ` Sin conectar: ${sinConectar.join("; ")}.` : ""}`
      : `⚠️ Ninguna API cotizando: el envío a domicilio no se puede cobrar y queda solo el retiro.${sinConectar.length ? ` Falta configurar ${sinConectar.join("; ")}.` : ""}`,
    cotizando.length > 0);
}

$("#proveedores-envio").addEventListener("change", async (e) => {
  const check = e.target.closest("[data-proveedor]");
  if (!check) return;
  const id = check.dataset.proveedor;
  const activo = check.checked;
  check.disabled = true;
  try {
    await api("/api/admin-config", {
      method: "PATCH",
      body: JSON.stringify({ clave: PROVEEDORES_ENVIO[id].clave, valor: activo ? 1 : 0 }),
    });
    proveedoresEnvioCache[id].activo = activo;
    renderProveedoresEnvio();
    toast(`${activo ? "✅" : "🚫"} ${PROVEEDORES_ENVIO[id].nombre} ${activo ? "vuelve a cotizar" : "deja de cotizar"}`);
  } catch (err) {
    check.checked = !activo;
    check.disabled = false;
    toast(`⚠️ ${err.message}`);
  }
});

// ===== Transportistas habilitados =====
// Se prenden y apagan de a uno; el cambio impacta en el carrito en cuanto
// vence el caché del backend (5 minutos).
let transportistasCache = [];

async function cargarTransportistas() {
  const caja = $("#transportistas");
  caja.innerHTML = `<p class="px-config__vacio">Cargando transportistas…</p>`;
  try {
    const { transportistas } = await api("/api/admin-transportistas");
    transportistasCache = transportistas;
    renderTransportistas();
  } catch (err) {
    caja.innerHTML = `<p class="px-config__vacio">⚠️ ${escapar(err.message)}</p>`;
  }
}

function renderTransportistas() {
  const caja = $("#transportistas");
  if (!transportistasCache.length) {
    caja.innerHTML = `<p class="px-config__vacio">Todavía no hay transportistas: aparecen solos con la primera cotización de envío.</p>`;
    return;
  }
  const prendidos = transportistasCache.filter((t) => t.activo).length;
  caja.innerHTML = transportistasCache.map((t) => {
    const visto = t.visto ? new Date(t.visto) : null;
    const cuando = visto && !isNaN(visto) ? visto.toLocaleDateString("es-AR", { day: "numeric", month: "short" }) : "";
    return `<label class="transportista${t.activo ? " transportista--activo" : ""}">
        <input type="checkbox" data-transportista="${escapar(t.nombre)}" ${t.activo ? "checked" : ""}>
        <span class="transportista__nombre">${escapar(t.nombre)}</span>
        ${cuando ? `<span class="transportista__visto">visto ${escapar(cuando)}</span>` : ""}
      </label>`;
  }).join("") +
    `<p class="px-config__vacio">${prendidos} prendido${prendidos === 1 ? "" : "s"} de ${transportistasCache.length}${prendidos === 0 ? " · sin ninguno, el envío a domicilio no se puede cobrar" : ""}</p>`;
}

$("#transportistas").addEventListener("change", async (e) => {
  const check = e.target.closest("[data-transportista]");
  if (!check) return;
  const nombre = check.dataset.transportista;
  const activo = check.checked;
  check.disabled = true;
  try {
    await api("/api/admin-transportistas", { method: "PATCH", body: JSON.stringify({ nombre, activo }) });
    const fila = transportistasCache.find((t) => t.nombre === nombre);
    if (fila) fila.activo = activo;
    renderTransportistas();
    toast(`${activo ? "✅" : "🚫"} ${nombre} ${activo ? "se muestra" : "queda oculto"} en el carrito`);
  } catch (err) {
    check.checked = !activo;
    check.disabled = false;
    toast(`⚠️ ${err.message}`);
  }
});

// ===== Simulador de cotización en vivo (/admin → Ajustes → Envío) =====
if ($("#simulador-envio")) {
  $("#simulador-envio").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#sim-btn");
    const caja = $("#sim-resultado");
    btn.disabled = true;
    caja.innerHTML = `<p class="px-config__vacio">Consultando proveedores activos…</p>`;
    try {
      const r = await api("/api/admin-envio-simular", {
        method: "POST",
        body: JSON.stringify({
          cp: $("#sim-cp").value.trim(),
          ciudad: $("#sim-ciudad").value.trim(),
          provincia: $("#sim-provincia").value,
          pesoGramos: Number($("#sim-peso").value) || 260,
          valorDeclarado: Number($("#sim-valor").value) || 20000,
        }),
      });
      const provs = (r.porProveedor || []).map((p) => {
        const nom = (PROVEEDORES_ENVIO[p.id] && PROVEEDORES_ENVIO[p.id].nombre) || p.id;
        return p.ok
          ? `<span class="sim-prov">✓ ${escapar(nom)}: ${p.cantidad} op. (${p.ms} ms)</span>`
          : `<span class="sim-prov sim-prov--error">✕ ${escapar(nom)}: ${escapar(p.error)} (${p.ms} ms)</span>`;
      }).join("");

      const opciones = (r.opcionesCliente || []).length
        ? r.opcionesCliente.map((o) => {
            const mod = o.local ? "🛵 Local" : o.tipo === "sucursal" ? "🏤 Sucursal" : "📦 Domicilio";
            const meta = [mod, o.servicio, o.plazo, `vía ${NOMBRES_PROVEEDOR[o.proveedor] || o.proveedor}`, o.sucursales ? `${o.sucursales} sucursales` : ""]
              .filter(Boolean).map(escapar).join(" · ");
            const precio = o.gratis
              ? `<strong>Gratis</strong>${o.precioOriginal ? ` <small>(antes ${formato.format(o.precioOriginal)})</small>` : ""}`
              : `<strong>${formato.format(o.precio)}</strong>`;
            return `<div class="sim-opcion">
                <div><strong>${escapar(o.transportista)}</strong><div class="sim-opcion__meta">${meta}</div></div>
                <div>${precio}</div>
              </div>`;
          }).join("")
        : `<p class="px-config__vacio">Ninguna opción disponible para ese destino.</p>`;

      const pk = r.paquete;
      caja.innerHTML = `<p class="sim-opcion__meta">Paquete simulado: <strong>${pk.pesoGramos} g</strong> · caja ${escapar(pk.caja)} (${pk.alto}×${pk.ancho}×${pk.largo} cm) · valor ${formato.format(r.valorDeclarado)}</p>
        <div class="sim-provs">${provs || `<span class="sim-prov sim-prov--error">Sin proveedores activos</span>`}</div>
        <div class="sim-tabla">${opciones}</div>`;
    } catch (err) {
      caja.innerHTML = `<p class="px-alerta">⚠️ ${escapar(err.message)}</p>`;
    } finally {
      btn.disabled = false;
    }
  });
}

// Una fila por método de pago de MP (los que tienen su propia clave de config).
// Se guardan solas, igual que el resto de la configuración.
function renderComisionesMp() {
  const porMetodo = cfgPrecios.comisionMpMetodos || {};
  $("#cfg-comision-metodos").innerHTML = METODOS_MP.filter((m) => m.config).map((m) => {
    const valor = porMetodo[m.clave] != null ? porMetodo[m.clave] : 0;
    return `<div class="px-config__fila px-config__fila--metodo">
        <div class="px-config__info"><strong>${escapar(m.etiqueta)}</strong></div>
        <div class="px-config__control">
          <input data-clave="${m.config}" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${valor}" aria-label="Comisión de MP: ${escapar(m.etiqueta)}">
          <span class="px-unidad">%</span>
          <span class="px-estado" data-estado></span>
        </div>
      </div>`;
  }).join("");
}

// ===== Insumos: tabla con guardado automático =====
function actualizarTotalesInsumos() {
  const cfg = cfgLocal();
  $("#insumos-totales").textContent = cfg && insumosCache.length
    ? ` (total por unidad ${formato.format(cfg.fijoUnidad)} · por pack ${formato.format(cfg.fijoPack)})`
    : "";
}

function renderInsumos() {
  const c = $("#insumos");
  actualizarTotalesInsumos();
  if (!insumosCache.length) {
    c.innerHTML = `<div class="vacio">Sin insumos cargados.</div>`;
    return;
  }
  c.innerHTML = `<div class="px-tabla">
      <div class="px-tabla__fila px-tabla__head">
        <span>Insumo</span><span>Costo por pieza</span><span>× por unidad</span><span>× por pack</span><span></span><span></span>
      </div>
      ${insumosCache.map((i) => `<div class="px-tabla__fila" data-insumo="${escapar(i.id)}">
        <span class="px-tabla__nombre">${escapar(i.nombre)}</span>
        <input type="number" min="0" step="0.01" inputmode="decimal" value="${Number(i.costo)}" data-campo="costo" aria-label="Costo por pieza de ${escapar(i.nombre)}">
        <input type="number" min="0" step="1" inputmode="numeric" value="${Number(i.cant_unidad)}" data-campo="cant_unidad" aria-label="Cantidad por unidad de ${escapar(i.nombre)}">
        <input type="number" min="0" step="1" inputmode="numeric" value="${Number(i.cant_pack)}" data-campo="cant_pack" aria-label="Cantidad por pack de ${escapar(i.nombre)}">
        <span class="px-estado" data-estado></span>
        <button type="button" class="px-borrar" data-borrar title="Borrar insumo">🗑</button>
      </div>`).join("")}
    </div>`;
}

// Al editar cualquier campo: se guarda solo (con una pausa corta) y todos los
// costos de arriba se recalculan al instante.
const insumosPendientes = new Map();
$("#insumos").addEventListener("input", (e) => {
  const fila = e.target.closest("[data-insumo]");
  if (!fila || !e.target.matches("[data-campo]")) return;
  ponerEstado(fila, "Guardando…");
  clearTimeout(insumosPendientes.get(fila.dataset.insumo));
  insumosPendientes.set(fila.dataset.insumo, setTimeout(() => guardarInsumo(fila), 700));
});

async function guardarInsumo(fila) {
  const id = fila.dataset.insumo;
  const leer = (campo) => Number(fila.querySelector(`[data-campo="${campo}"]`).value) || 0;
  try {
    const margenes = margenesActuales(); // antes del cambio, para mantenerlos
    const { insumo } = await api("/api/admin-config", {
      method: "PATCH",
      body: JSON.stringify({ id, costo: leer("costo"), cant_unidad: leer("cant_unidad"), cant_pack: leer("cant_pack") }),
    });
    const idx = insumosCache.findIndex((x) => x.id === id);
    if (idx >= 0) insumosCache[idx] = { ...insumosCache[idx], ...insumo };
    ponerEstado(fila, "✓ Guardado", true);
    aplicarCambioDeCostos(margenes);
  } catch (err) {
    ponerEstado(fila, `⚠️ ${err.message}`);
  }
}

$("#insumos").addEventListener("click", async (e) => {
  const boton = e.target.closest("[data-borrar]");
  if (!boton) return;
  const fila = boton.closest("[data-insumo]");
  const nombre = fila.querySelector(".px-tabla__nombre").textContent;
  if (!await confirmar(`¿Borrar "${nombre}"? El costo de todos los productos baja en consecuencia.`)) return;
  boton.disabled = true;
  try {
    const margenes = margenesActuales();
    await api(`/api/admin-config?id=${encodeURIComponent(fila.dataset.insumo)}`, { method: "DELETE" });
    insumosCache = insumosCache.filter((x) => x.id !== fila.dataset.insumo);
    renderInsumos();
    aplicarCambioDeCostos(margenes);
  } catch (err) {
    ponerEstado(fila, `⚠️ ${err.message}`);
    boton.disabled = false;
  }
});

// Alta de insumo (formulario plegado detrás de "+ Agregar insumo")
$("#insumo-nuevo-toggle").addEventListener("click", () => {
  const form = $("#insumo-form");
  form.hidden = !form.hidden;
  if (!form.hidden) $("#insumo-nombre").focus();
});
$("#insumo-cancelar").addEventListener("click", () => {
  $("#insumo-form").reset();
  $("#insumo-form").hidden = true;
});

// Calculadora de lote: precio del lote ÷ unidades = costo por pieza
function calcularLote() {
  const precio = Number($("#insumo-lote-precio").value) || 0;
  const cant = Number($("#insumo-lote-cant").value) || 0;
  if (precio > 0 && cant > 0) {
    $("#insumo-costo").value = Math.round((precio / cant) * 100) / 100;
  }
}
$("#insumo-lote-precio").addEventListener("input", calcularLote);
$("#insumo-lote-cant").addEventListener("input", calcularLote);

$("#insumo-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = e.target.querySelector('button[type="submit"]');
  boton.disabled = true;
  try {
    const margenes = margenesActuales();
    const { insumo } = await api("/api/admin-config", {
      method: "POST",
      body: JSON.stringify({
        nombre: $("#insumo-nombre").value,
        costo: Number($("#insumo-costo").value),
        cant_unidad: Number($("#insumo-cant-unidad").value) || 0,
        cant_pack: Number($("#insumo-cant-pack").value) || 0,
      }),
    });
    insumosCache.push(insumo);
    $("#insumo-form").reset();
    $("#insumo-cant-unidad").value = 1;
    $("#insumo-cant-pack").value = 1;
    $("#insumo-form").hidden = true;
    renderInsumos();
    aplicarCambioDeCostos(margenes);
  } catch (err) {
    toast(`⚠️ ${err.message}`);
  } finally {
    boton.disabled = false;
  }
});

// ===== Configuración global (se guarda sola) =====
const configPendientes = new Map();
// Delegado: las comisiones por método de MP se renderizan después (ver
// renderComisionesMp), así que no alcanza con enganchar los inputs del HTML.
document.addEventListener("input", (e) => {
  const input = e.target.closest(".px-config input[data-clave]");
  if (!input) return;
  const fila = input.closest(".px-config__fila");
  ponerEstado(fila, "Guardando…");
  clearTimeout(configPendientes.get(input.dataset.clave));
  configPendientes.set(input.dataset.clave, setTimeout(() => guardarConfigGlobal(input, fila), 800));
});
document.addEventListener("change", (e) => {
  const select = e.target.closest(".px-config select[data-clave]");
  if (!select) return;
  const fila = select.closest(".px-config__fila");
  ponerEstado(fila, "Guardando…");
  guardarConfigGlobal(select, fila);
});

async function guardarConfigGlobal(input, fila) {
  const clave = input.dataset.clave;
  const valor = Number(input.value);
  if (input.value === "" || !Number.isFinite(valor) || valor < 0) {
    ponerEstado(fila, "⚠️ Valor inválido");
    return;
  }
  try {
    const margenes = margenesActuales(); // antes del cambio, para mantenerlos
    await api("/api/admin-config", { method: "PATCH", body: JSON.stringify({ clave, valor }) });
    if (clave === "gramos_por_bag") {
      cfgPrecios.gramosPorBag = valor;
      ponerEstado(fila, "✓ Guardado", true);
      aplicarCambioDeCostos(margenes);
    } else if (clave === "pack_descuento") {
      cfgPrecios.packDescuento = valor;
      // los packs guardados se re-derivan del precio de unidad (que no cambia)
      ponerEstado(fila, "Actualizando packs…");
      await api("/api/admin-config", { method: "POST", body: JSON.stringify({ accion: "recalcular", modo: "packs" }) });
      const data = await api("/api/admin-precios");
      preciosCache = data.productos;
      renderPrecios();
      ponerEstado(fila, "✓ Guardado", true);
      toast("Packs recalculados con el nuevo descuento.");
    } else {
      // Claves sin efecto sobre precios (pesos de envío, comisión MP): solo se
      // guardan. La comisión sí impacta en la contribución de Insights, así que
      // actualizamos su valor local para que se refleje sin recargar.
      if (clave === "redondeo_transferencia") {
        cfgPrecios.redondeoTransferencia = valor;
        CONFIG.transferencia.redondeo = valor;
      }
      if (clave === "comision_mercadopago") {
        cfgPrecios.comisionMp = valor;
        cfgComisionMp.comisionMp = valor;
      }
      const metodoMp = METODOS_MP.find((m) => m.config === clave);
      if (metodoMp) {
        cfgPrecios.comisionMpMetodos = { ...(cfgPrecios.comisionMpMetodos || {}), [metodoMp.clave]: valor };
        cfgComisionMp.comisionMpMetodos = { ...cfgComisionMp.comisionMpMetodos, [metodoMp.clave]: valor };
      }
      ponerEstado(fila, "✓ Guardado", true);
    }
  } catch (err) {
    ponerEstado(fila, `⚠️ ${err.message}`);
  }
}

// ===== Cupones =====
function valorCupon(c) {
  if (c.tipo === "2x1_drip") {
    const n = Math.max(1, Number(c.valor) || 1);
    return n === 1 ? "2×1 en drip bag" : `2×1 en drip bags (hasta ${n} gratis)`;
  }
  return c.tipo === "porcentaje" ? `${c.valor}% OFF` : `${formato.format(c.valor)} OFF`;
}

function actualizarCampoValorCupon() {
  const es2x1 = $("#cupon-tipo").value === "2x1_drip";
  const campo = $("#cupon-valor");
  campo.placeholder = es2x1 ? "Máx. drip bags gratis (1 = una sola)" : "Valor";
  if (es2x1 && !campo.value) campo.value = "1";
}
$("#cupon-tipo").addEventListener("change", actualizarCampoValorCupon);

function renderCupones(cupones) {
  const contenedor = $("#cupones");
  if (!cupones || !cupones.length) {
    contenedor.innerHTML = estadoVacio({ icono: "a-cupones", titulo: "Todavía no hay cupones", texto: "Creá el primero con el formulario de arriba: un código, el tipo de descuento y listo. Cada cliente lo puede usar una vez.", boton: `<button type="button" class="p-btn p-sec" data-enfocar="#cupon-codigo"><svg class="ico"><use href="#a-mas-uno"/></svg>Crear cupón</button>` });
    return;
  }
  contenedor.innerHTML = cupones.map((c) => `<article class="fila ticket${c.activo ? "" : " fila--inactivo"}">
      <span class="ticket__valor">${escapar(valorCupon(c))}</span>
      <div class="fila__info">
        <strong class="ticket__codigo">${escapar(c.codigo)}</strong>
        <span class="fila__dato">${c.minimo ? `Mínimo ${formato.format(c.minimo)}` : "Sin mínimo"}${c.descripcion ? " · " + escapar(c.descripcion) : ""}</span>
      </div>
      <div class="fila__form">
        <button class="${c.activo ? "sec" : ""}" data-cupon-toggle="${escapar(c.codigo)}" data-activo="${c.activo}">${c.activo ? "Desactivar" : "Activar"}</button>
      </div>
    </article>`).join("");
}

async function cargarCupones() {
  esqueletoSiVacio("#cupones", 3, "baja");
  try {
    const { cupones } = await api("/api/admin-cupones");
    renderCupones(cupones);
    mensaje("#cupon-message", "");
  } catch (err) {
    mensaje("#cupon-message", `⚠️ ${err.message}`);
  }
}

$("#cupon-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const cupon = {
    codigo: $("#cupon-codigo").value,
    tipo: $("#cupon-tipo").value,
    valor: Number($("#cupon-valor").value),
    minimo: Number($("#cupon-minimo").value) || 0,
    descripcion: $("#cupon-desc").value,
  };
  try {
    const r = await api("/api/admin-cupones", { method: "POST", body: JSON.stringify(cupon) });
    mensaje("#cupon-message", `✅ Cupón ${r.cupon.codigo} guardado`, true);
    $("#cupon-form").reset();
    actualizarCampoValorCupon();
    cargarCupones();
  } catch (err) {
    mensaje("#cupon-message", `⚠️ ${err.message}`);
  }
});

$("#cupones").addEventListener("click", async (e) => {
  const boton = e.target.closest("[data-cupon-toggle]");
  if (!boton) return;
  boton.disabled = true;
  try {
    await api("/api/admin-cupones", {
      method: "PATCH",
      body: JSON.stringify({ codigo: boton.dataset.cuponToggle, activo: boton.dataset.activo !== "true" }),
    });
    cargarCupones();
  } catch (err) {
    mensaje("#cupon-message", `⚠️ ${err.message}`);
    boton.disabled = false;
  }
});

// ===== Reseñas de clientes =====
// Las que se muestran en la tienda. Solo opiniones reales, cargadas a mano.
let resenasCache = [];
let resenaEditando = null; // id de la reseña que se está editando

function renderResenasAdmin() {
  const contenedor = $("#resenas");
  if (!resenasCache.length) {
    contenedor.innerHTML = estadoVacio({ icono: "a-resenas", titulo: "Todavía no hay reseñas", texto: "Llegan solas unos días después de cada compra. También podés cargar una opinión real que te hayan mandado." });
    return;
  }
  // Las nuevas (que dejaron clientes desde el link del mail) piden una
  // decisión: Publicar o Descartar. Las de clientes no se editan.
  contenedor.innerHTML = resenasCache.map((r) => {
    const estado = r.pendiente ? "Nueva, sin revisar" : r.activo ? "Publicada" : "Oculta";
    return `<article class="fila resena${r.pendiente ? " fila--nueva" : r.activo ? "" : " fila--inactivo"}">
      ${avatar(r.nombre)}
      <div class="fila__info">
        <strong>${escapar(r.nombre)} <span class="resena-fila__estrellas">${"★".repeat(r.estrellas || 5)}</span>
          ${r.pendiente ? `<span class="resena-fila__chip resena-fila__chip--nueva">Nueva</span>` : ""}
          ${r.verificada ? `<span class="resena-fila__chip">Compra verificada</span>` : ""}</strong>
        ${r.detalle || r.producto ? `<span class="fila__dato">${escapar(r.detalle || `Compró ${r.producto}`)}</span>` : ""}
        <span class="resena-fila__texto">${escapar(r.texto)}</span>
        <span class="fila__dato">${estado} · ${escapar(new Date(r.creado).toLocaleDateString("es-AR", { dateStyle: "medium" }))}</span>
      </div>
      <div class="fila__form">
        ${r.verificada ? "" : `<button class="sec" data-resena-editar="${escapar(r.id)}">Editar</button>`}
        ${r.pendiente
          ? `<button data-resena-toggle="${escapar(r.id)}" data-activo="false">Publicar</button>
             <button class="sec" data-resena-toggle="${escapar(r.id)}" data-activo="true">Descartar</button>`
          : `<button class="${r.activo ? "sec" : ""}" data-resena-toggle="${escapar(r.id)}" data-activo="${r.activo}">${r.activo ? "Ocultar" : "Publicar"}</button>`}
        <button class="sec" data-resena-borrar="${escapar(r.id)}">Borrar</button>
      </div>
    </article>`;
  }).join("");
  marcarResenasNuevas();
}

// "Reseñas (2)" en la pestaña cuando hay nuevas esperando aprobación
function marcarResenasNuevas() {
  const nuevas = resenasCache.filter((r) => r.pendiente).length;
  $("#tab-resenas").textContent = nuevas ? `Reseñas (${nuevas})` : "Reseñas";
  $("#tab-resenas").classList.toggle("tab-aviso", nuevas > 0);
  renderInicio();
}

async function cargarResenas() {
  esqueletoSiVacio("#resenas", 3);
  try {
    const datos = await api("/api/admin-resenas");
    resenasCache = Array.isArray(datos.resenas) ? datos.resenas : [];
    renderResenasAdmin();
    mensaje("#resena-message", "");
  } catch (err) {
    mensaje("#resena-message", `⚠️ ${err.message}`);
  }
}

function terminarEdicionResena() {
  resenaEditando = null;
  $("#resena-form").reset();
  $("#resena-guardar").textContent = "Publicar reseña";
  $("#resena-cancelar").hidden = true;
}

$("#resena-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#resena-guardar");
  boton.disabled = true;
  try {
    await api("/api/admin-resenas", {
      method: "POST",
      body: JSON.stringify({
        id: resenaEditando || undefined,
        nombre: $("#resena-nombre").value,
        detalle: $("#resena-detalle").value,
        estrellas: Number($("#resena-estrellas").value),
        texto: $("#resena-texto").value,
      }),
    });
    const aviso = resenaEditando ? "✅ Reseña actualizada" : "✅ Reseña publicada en la tienda";
    terminarEdicionResena();
    await cargarResenas(); // primero recargar: si no, la carga borra el aviso
    mensaje("#resena-message", aviso, true);
  } catch (err) {
    mensaje("#resena-message", `⚠️ ${err.message}`);
  } finally {
    boton.disabled = false;
  }
});
$("#resena-cancelar").addEventListener("click", terminarEdicionResena);

$("#resenas").addEventListener("click", async (e) => {
  const editar = e.target.closest("[data-resena-editar]");
  if (editar) {
    const r = resenasCache.find((x) => x.id === editar.dataset.resenaEditar);
    if (!r) return;
    resenaEditando = r.id;
    $("#resena-nombre").value = r.nombre;
    $("#resena-detalle").value = r.detalle || "";
    $("#resena-estrellas").value = String(r.estrellas || 5);
    $("#resena-texto").value = r.texto;
    $("#resena-guardar").textContent = "Guardar cambios";
    $("#resena-cancelar").hidden = false;
    $("#resena-form").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const boton = e.target.closest("[data-resena-toggle], [data-resena-borrar]");
  if (!boton) return;
  const borrar = boton.dataset.resenaBorrar;
  if (borrar && !await confirmar("¿Borrar esta reseña? No se puede deshacer (si solo querés sacarla de la tienda, usá Ocultar).")) return;
  boton.disabled = true;
  try {
    if (borrar) {
      await api(`/api/admin-resenas?id=${encodeURIComponent(borrar)}`, { method: "DELETE" });
      if (resenaEditando === borrar) terminarEdicionResena();
    } else {
      await api("/api/admin-resenas", {
        method: "PATCH",
        body: JSON.stringify({ id: boton.dataset.resenaToggle, activo: boton.dataset.activo !== "true" }),
      });
    }
    cargarResenas();
  } catch (err) {
    mensaje("#resena-message", `⚠️ ${err.message}`);
    boton.disabled = false;
  }
});

// ===== Alta de producto =====
// Tipo de producto: 'cafe' (fórmula por kilo) o 'simple' (precio fijo a mano)
let productoTipo = "cafe";
// Categoría, solo aplica a 'simple': 'cafe_bolsa' (café en bolsa 1/4) o 'merch' (tazas y otros)
let productoCategoria = "cafe_bolsa";
// El café en bolsa (1/4) es el mismo café que las drip bags en otra
// presentación, así que muestra los mismos campos descriptivos; las tazas y
// otros productos no los necesitan.
function actualizarCamposDescriptivos() {
  const mostrar = productoTipo === "cafe" || (productoTipo === "simple" && productoCategoria === "cafe_bolsa");
  $("#campos-cafe").hidden = !mostrar;
}
function actualizarPlaceholderNombre() {
  const ejemplo = productoTipo === "cafe"
    ? "ej. Café en Grano"
    : productoCategoria === "cafe_bolsa"
      ? "ej. Andino - Bolsa 1/4"
      : "ej. Taza Merla";
  $("#prod-nombre").placeholder = ejemplo;
}
function aplicarTipoProducto(tipo) {
  productoTipo = tipo;
  const esSimple = tipo === "simple";
  $("#prod-tipo").querySelectorAll("button").forEach((x) => x.classList.toggle("px-chip--activo", x.dataset.tipo === tipo));
  $("#prod-categoria").hidden = !esSimple;
  $("#prod-categoria-nueva-campo").hidden = !esSimple || productoCategoria !== "__nueva";
  // El costo se muestra en ambos: por kilo en café (requerido) y por unidad
  // en los simples (opcional, para ver el margen).
  $("#prod-costo").required = !esSimple;
  $("#prod-costo-etq").textContent = esSimple ? "Costo por unidad (opcional)" : "Costo por kilo";
  $("#prod-precio").closest(".campo").hidden = !esSimple;
  $("#prod-precio").required = esSimple;
  $("#prod-stock-etq").textContent = esSimple ? "Stock inicial (unidades)" : "Stock inicial (bags)";
  $("#prod-preview").textContent = "";
  actualizarCamposDescriptivos();
  actualizarPlaceholderNombre();
}
$("#prod-tipo").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tipo]");
  if (b) aplicarTipoProducto(b.dataset.tipo);
});
$("#prod-categoria").addEventListener("click", (e) => {
  const b = e.target.closest("[data-categoria]");
  if (!b) return;
  productoCategoria = b.dataset.categoria;
  $("#prod-categoria").querySelectorAll("button").forEach((x) => x.classList.toggle("px-chip--activo", x === b));
  $("#prod-categoria-nueva-campo").hidden = productoCategoria !== "__nueva";
  if (productoCategoria === "__nueva") $("#prod-categoria-nueva").focus();
  // Tazas y otros no llevan info de café: se limpia lo que haya quedado tipeado
  if (productoCategoria !== "cafe_bolsa") {
    ["#prod-origen", "#prod-region", "#prod-variedad", "#prod-proceso", "#prod-tostador", "#prod-sca", "#prod-notas"]
      .forEach((sel) => { $(sel).value = ""; });
  }
  actualizarCamposDescriptivos();
  actualizarPlaceholderNombre();
});

// Vista previa del costo mientras se escribe (el precio final se decide en Precios)
// Vista previa según el tipo: café calcula el precio inicial desde el costo del
// kilo; el simple muestra el margen contra el precio de venta que se tipee.
function actualizarPreviewCosto() {
  const costo = Number($("#prod-costo").value) || 0;
  const preview = $("#prod-preview");
  if (productoTipo === "simple") {
    const precio = Number($("#prod-precio").value) || 0;
    if (costo <= 0 || precio <= 0) { preview.textContent = ""; return; }
    if (precio < costo) { preview.textContent = "⚠️ El precio de venta está por debajo del costo."; return; }
    preview.textContent = `→ Margen ${margenSimple(costo, precio)}%`;
    return;
  }
  const cfg = cfgLocal();
  if (costo <= 0 || !cfg) { preview.textContent = ""; return; }
  const inicial = precioUnidadDesdeCosto(costo, cfg);
  preview.textContent = `→ Costo por unidad ${formato.format(Math.round(costoUnidad(costo, cfg)))} · precio inicial ${formato.format(inicial)} (después lo ajustás en Precios)`;
}
$("#prod-costo").addEventListener("input", actualizarPreviewCosto);
$("#prod-precio").addEventListener("input", actualizarPreviewCosto);

// La foto se lee como data URL y se sube al crear
let fotoDataUrl = null;
$("#prod-imagen").addEventListener("change", (e) => {
  const archivo = e.target.files[0];
  fotoDataUrl = null;
  $("#prod-thumb").hidden = true;
  if (!archivo) return;
  if (archivo.size > 5 * 1024 * 1024) {
    mensaje("#producto-message", "⚠️ La foto supera los 5 MB");
    e.target.value = "";
    return;
  }
  const lector = new FileReader();
  lector.onload = () => {
    fotoDataUrl = lector.result;
    $("#prod-thumb").src = fotoDataUrl;
    $("#prod-thumb").hidden = false;
    mensaje("#producto-message", "");
  };
  lector.readAsDataURL(archivo);
});

$("#producto-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#producto-form").querySelector("button[type=submit]");
  boton.disabled = true;
  try {
    // 1) Si hay foto, primero la subimos a Storage
    let imagen = null;
    if (fotoDataUrl) {
      mensaje("#producto-message", "Subiendo la foto…");
      const r = await api("/api/admin-imagen", {
        method: "POST",
        body: JSON.stringify({ nombre: $("#prod-nombre").value, dataUrl: fotoDataUrl }),
      });
      imagen = r.url;
    }

    // 2) Creamos el producto (oculto) con su(s) presentación(es)
    mensaje("#producto-message", "Creando el producto…");
    const esSimple = productoTipo === "simple";
    if (esSimple && productoCategoria === "__nueva" && !$("#prod-categoria-nueva").value.trim()) {
      throw new Error("Escribí el nombre de la nueva categoría");
    }
    const cuerpo = esSimple
      ? {
          tipo: "simple",
          categoria: productoCategoria === "__nueva" ? $("#prod-categoria-nueva").value.trim() : productoCategoria,
          nombre: $("#prod-nombre").value,
          precio: Number($("#prod-precio").value),
          costo: $("#prod-costo").value.trim(), // opcional; "" = sin costo
          stock: Number($("#prod-stock").value) || 0,
          // Solo se completan si la categoría es "Café en bolsa (1/4)"; en
          // "Tazas y otros" quedan vacíos (se limpian solos al elegir esa categoría)
          origen: $("#prod-origen").value,
          region: $("#prod-region").value,
          variedad: $("#prod-variedad").value,
          proceso: $("#prod-proceso").value,
          tostador: $("#prod-tostador").value,
          sca: $("#prod-sca").value,
          notas: $("#prod-notas").value,
          descripcion: $("#prod-descripcion").value,
          imagen,
        }
      : {
          tipo: "cafe",
          nombre: $("#prod-nombre").value,
          costo_kg: Number($("#prod-costo").value),
          stock: Number($("#prod-stock").value) || 0,
          origen: $("#prod-origen").value,
          region: $("#prod-region").value,
          variedad: $("#prod-variedad").value,
          proceso: $("#prod-proceso").value,
          tostador: $("#prod-tostador").value,
          sca: $("#prod-sca").value,
          notas: $("#prod-notas").value,
          descripcion: $("#prod-descripcion").value,
          imagen,
        };
    const r = await api("/api/admin-productos", { method: "POST", body: JSON.stringify(cuerpo) });
    mensaje("#producto-message", esSimple
      ? `✅ ${r.producto.nombre} creado (oculto) · ${formato.format(r.precio)}`
      : `✅ ${r.producto.nombre} creado (oculto) · unidad ${formato.format(r.precio)} · pack ${formato.format(r.precioPack)}`, true);
    $("#producto-form").reset();
    aplicarTipoProducto("cafe");
    productoCategoria = "cafe_bolsa";
    $("#prod-categoria").querySelectorAll("button").forEach((x) => x.classList.toggle("px-chip--activo", x.dataset.categoria === "cafe_bolsa"));
    $("#prod-categoria-nueva-campo").hidden = true;
    $("#prod-thumb").hidden = true;
    fotoDataUrl = null;
    invalidarPrecios(); // que Precios muestre el producto nuevo
    cargarProductos();
  } catch (err) {
    mensaje("#producto-message", `⚠️ ${err.message}`);
  } finally {
    boton.disabled = false;
  }
});

// ===== Avisos por Telegram =====
// El token del bot es un Secret de Cloudflare (no pasa por el panel); el chat
// que recibe los avisos se descubre con "Conectar" (el último que le escribió).
function renderAvisos({ token, chat }) {
  const estado = $("#tg-estado");
  estado.textContent = chat && token
    ? "✅ Conectado: las ventas te llegan al Telegram."
    : token ? "Falta un paso: escribile al bot y tocá Conectar." : "Todavía no está configurado.";
  estado.classList.toggle("tg-estado--falta", !(chat && token));
  $("#tg-pasos").hidden = Boolean(chat && token);
  $("#tg-paso-bot").classList.toggle("tg-hecho", Boolean(token));
  $("#tg-paso-token").classList.toggle("tg-hecho", Boolean(token));
  $("#tg-conectar").textContent = chat && token ? "Volver a conectar" : "Conectar";
  $("#tg-conectar").className = chat && token ? "px-btn-sec" : "px-btn";
  $("#tg-probar").hidden = !(chat && token);
  $("#tg-desconectar").hidden = !chat;
}

// ===== Notificaciones en este dispositivo (Web Push) =====
// El panel instalado (pantalla de inicio) se suscribe con el service worker
// /sw-admin.js; el servidor guarda la suscripción y le manda los avisos.
// En iPhone solo funciona con el panel agregado a inicio y abierto desde ahí.
const pushSoportado = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const panelInstalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
let pushPendiente = false; // para la tarea de Inicio

function registrarSW() {
  return navigator.serviceWorker.register("/sw-admin.js", { scope: "/admin" });
}

function bytesDeBase64Url(t) {
  const b64 = t.replace(/-/g, "+").replace(/_/g, "/");
  const s = atob(b64 + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

function nombreDispositivo() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Otro";
}

async function estadoPush() {
  if (esIOS && !panelInstalado()) return { estado: "instalar" };
  if (!pushSoportado()) return { estado: "no-soportado" };
  if (Notification.permission === "denied") return { estado: "bloqueado" };
  const reg = await registrarSW();
  const sus = await reg.pushManager.getSubscription();
  return { estado: sus ? "activo" : "inactivo", sus, reg };
}

async function renderPush() {
  let e;
  try { e = await estadoPush(); } catch (err) { e = { estado: "error", error: err.message }; }
  const textos = {
    activo: "✅ Activadas en este dispositivo.",
    inactivo: "Todavía no están activadas en este dispositivo.",
    instalar: "Para recibirlas en el iPhone, primero agregá el panel a la pantalla de inicio:",
    bloqueado: "⚠️ Las notificaciones están bloqueadas para el panel. Habilitalas en la configuración del celular (Notificaciones → Merla Admin) o del navegador, y volvé a esta pantalla.",
    "no-soportado": "Este navegador no puede recibir notificaciones. Probá con Chrome, Safari o el panel instalado en el celular.",
    error: `⚠️ ${e.error || "No pude revisar el estado."}`,
  };
  $("#push-estado").textContent = textos[e.estado] || "";
  $("#push-estado").classList.toggle("tg-estado--falta", e.estado !== "activo");
  $("#push-instalar").hidden = e.estado !== "instalar";
  $("#push-activar").hidden = e.estado !== "inactivo";
  $("#push-probar").hidden = e.estado !== "activo";
  $("#push-desactivar").hidden = e.estado !== "activo";
  pushPendiente = e.estado === "inactivo" || e.estado === "instalar";
  return e;
}

$("#push-activar").addEventListener("click", async (ev) => {
  const boton = ev.currentTarget;
  // El permiso hay que pedirlo apenas se toca (si no, el iPhone lo ignora)
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") {
    mensaje("#push-mensaje", "⚠️ Sin permiso no se pueden mandar notificaciones. Tocá Activar de nuevo y elegí Permitir.");
    return renderPush();
  }
  cargando(boton, true);
  try {
    const { publica } = await api("/api/admin-push");
    const reg = await registrarSW();
    await navigator.serviceWorker.ready;
    const sus = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDeBase64Url(publica) });
    await api("/api/admin-push", { method: "POST", body: JSON.stringify({ accion: "suscribir", suscripcion: sus.toJSON(), dispositivo: nombreDispositivo() }) });
    const r = await api("/api/admin-push", { method: "POST", body: JSON.stringify({ accion: "probar" }) });
    mensaje("#push-mensaje", r.recibidos ? "Listo: te mandé una notificación de prueba." : "Activadas, pero la prueba no llegó. Tocá «Mandar prueba» en un rato.", Boolean(r.recibidos));
  } catch (err) {
    mensaje("#push-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(boton, false);
    await renderPush();
    renderInicio();
  }
});

$("#push-probar").addEventListener("click", async (ev) => {
  const boton = ev.currentTarget;
  cargando(boton, true);
  try {
    const r = await api("/api/admin-push", { method: "POST", body: JSON.stringify({ accion: "probar" }) });
    mensaje("#push-mensaje", r.recibidos ? `Prueba enviada a ${r.recibidos} dispositivo${r.recibidos === 1 ? "" : "s"}.` : "⚠️ No llegó a ningún dispositivo. Desactivá y volvé a activar.", Boolean(r.recibidos));
  } catch (err) {
    mensaje("#push-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(boton, false);
  }
});

$("#push-desactivar").addEventListener("click", async (ev) => {
  const boton = ev.currentTarget;
  cargando(boton, true);
  try {
    const { sus } = await estadoPush();
    if (sus) {
      await api("/api/admin-push", { method: "POST", body: JSON.stringify({ accion: "desuscribir", endpoint: sus.endpoint }) });
      await sus.unsubscribe();
    }
    mensaje("#push-mensaje", "Desactivadas en este dispositivo.", true);
  } catch (err) {
    mensaje("#push-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(boton, false);
    await renderPush();
    renderInicio();
  }
});

async function cargarAvisos() {
  renderPush();
  try {
    renderAvisos(await api("/api/admin-telegram"));
  } catch (err) {
    $("#tg-estado").textContent = `⚠️ ${err.message}`;
  }
}

async function accionTelegram(accion, boton) {
  boton.disabled = true;
  mensaje("#tg-mensaje", accion === "conectar" ? "Buscando tu chat…" : "Enviando…", true);
  try {
    const r = await api("/api/admin-telegram", { method: "POST", body: JSON.stringify({ accion }) });
    if (accion === "conectar") {
      const donde = r.nombre ? `${r.grupo ? "el grupo" : ""} «${r.nombre}»`.trim() : "tu chat";
      mensaje("#tg-mensaje", r.enviado ? `Listo: conectado con ${donde}. Fijate que te llegó el mensaje de prueba.` : `Conectado con ${donde}, pero no salió el mensaje de prueba.`, r.enviado);
    } else if (accion === "probar") {
      mensaje("#tg-mensaje", "Mensaje de prueba enviado.", true);
    } else {
      mensaje("#tg-mensaje", "Desconectado: ya no llegan avisos por Telegram.", true);
    }
    await cargarAvisos();
  } catch (err) {
    mensaje("#tg-mensaje", `⚠️ ${err.message}`);
  } finally {
    boton.disabled = false;
  }
}

$("#tg-conectar").addEventListener("click", (e) => accionTelegram("conectar", e.currentTarget));
$("#tg-probar").addEventListener("click", (e) => accionTelegram("probar", e.currentTarget));
$("#tg-desconectar").addEventListener("click", async (e) => {
  const boton = e.currentTarget;
  if (await confirmar("¿Dejar de recibir los avisos por Telegram?")) accionTelegram("desconectar", boton);
});

// ===== Presupuestos =====
// Se arman acá y el cliente los ve en /presupuesto/<token>, donde los puede
// guardar en PDF y aceptar (llega el aviso). Las cuentas se rehacen en el
// servidor; acá solo se muestran mientras se edita.
let presupuestosCache = [];
let catalogoPresu = [];
let insumosPresu = null;
let presuEditando = null; // id del presupuesto que se está editando
const ESTADOS_PRESU = { borrador: "Borrador", enviado: "Enviado", aceptado: "Aceptado", rechazado: "Rechazado" };
const numeroPresu = (n) => `#${String(n || 0).padStart(4, "0")}`;
const linkPresu = (p) => `${location.origin}/presupuesto/${p.token}`;
const venceElPresu = (p) => new Date(new Date(p.creado).getTime() + (Number(p.validez_dias) || 15) * 86400000);

function waPresu(p) {
  let tel = String(p.cliente_telefono || "").replace(/\D/g, "");
  if (tel && !tel.startsWith("54")) {
    tel = tel.replace(/^0/, "");
    if (tel.length > 10) tel = tel.replace(/^(\d{2,4})15/, "$1"); // "221 15 555-1234" → sin el 15
    tel = "549" + tel;
  }
  const texto = `¡Hola ${p.cliente_nombre}! Te paso el presupuesto ${numeroPresu(p.numero)} de Merla Coffee: ${linkPresu(p)}`;
  return `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`;
}

async function cargarPresupuestos() {
  esqueletoSiVacio("#pre-lista", 3);
  try {
    const d = await api("/api/admin-presupuestos");
    presupuestosCache = Array.isArray(d.presupuestos) ? d.presupuestos : [];
    mensaje("#pre-mensaje", "");
    renderPresupuestos();
  } catch (err) {
    mensaje("#pre-mensaje", `⚠️ ${err.message}`);
  }
}

function renderPresupuestos() {
  const lista = $("#pre-lista");
  if (!presupuestosCache.length) {
    lista.innerHTML = estadoVacio({ icono: "a-presupuesto", titulo: "Todavía no armaste presupuestos", texto: "Para cafeterías y mayoristas: el cliente lo abre con un link, lo guarda en PDF y lo acepta con un botón.", boton: `<button type="button" class="p-btn p-pri" data-clic="#pre-nuevo"><svg class="ico"><use href="#a-mas-uno"/></svg>Nuevo presupuesto</button>` });
    return;
  }
  lista.innerHTML = presupuestosCache.map((p) => {
    const vencido = venceElPresu(p) < new Date() && !["aceptado", "rechazado"].includes(p.estado);
    const deCatalogo = (p.items || []).some((i) => i.presentacion);
    const resumen = (p.items || []).map((i) => `${i.qty}× ${i.descripcion}`).join(" · ");
    return `<article class="pre-fila pre-fila--${escapar(p.estado)}" data-presu="${escapar(p.id)}">
        <div class="pre-fila__principal">
          <span class="fp__num">${escapar(numeroPresu(p.numero))}</span>
          <span class="fp__quien"><strong>${escapar(p.cliente_nombre)}</strong><small>${escapar(resumen)}</small></span>
          <strong class="fp__total">${formato.format(p.total || 0)}</strong>
        </div>
        <div class="pre-fila__meta">
          <select data-presu-estado aria-label="Estado del presupuesto">${Object.entries(ESTADOS_PRESU).map(([k, v]) => `<option value="${k}"${p.estado === k ? " selected" : ""}>${v}</option>`).join("")}</select>
          <span>${new Date(p.creado).toLocaleDateString("es-AR", { day: "numeric", month: "short" })} · ${vencido ? '<b class="pre-vencido">vencido</b>' : `vale hasta el ${venceElPresu(p).toLocaleDateString("es-AR", { day: "numeric", month: "short" })}`}</span>
        </div>
        <div class="pre-fila__acciones">
          <a class="p-btn p-pri p-sm" href="${escapar(waPresu(p))}" target="_blank" rel="noopener" data-presu-enviar><svg class="ico"><use href="#a-chat"/></svg>WhatsApp</a>
          <button type="button" class="p-btn p-sec p-sm" data-presu-accion="copiar"><svg class="ico"><use href="#a-link"/></svg><span>Copiar link</span></button>
          <a class="p-btn p-sec p-sm" href="${escapar(linkPresu(p))}" target="_blank" rel="noopener">Ver</a>
          <button type="button" class="p-btn p-sec p-sm" data-presu-accion="editar">Editar</button>
          ${p.estado === "aceptado" && deCatalogo ? `<button type="button" class="p-btn p-ok p-sm" data-presu-accion="pedido"><svg class="ico"><use href="#a-check"/></svg>Cargar como pedido</button>` : ""}
          <button type="button" class="p-btn p-texto p-sm" data-presu-accion="eliminar"><svg class="ico"><use href="#a-tacho"/></svg>Eliminar</button>
        </div>
      </article>`;
  }).join("");
}

async function cambiarPresu(id, cambios) {
  const { presupuesto } = await api("/api/admin-presupuestos", { method: "PATCH", body: JSON.stringify({ id, ...cambios }) });
  presupuestosCache = presupuestosCache.map((p) => (p.id === id ? presupuesto : p));
  renderPresupuestos();
  return presupuesto;
}

// Al mandarlo (WhatsApp o link copiado), un borrador pasa a "enviado"
function marcarEnviado(id) {
  const p = presupuestosCache.find((x) => x.id === id);
  if (p && p.estado === "borrador") cambiarPresu(id, { estado: "enviado" }).catch(() => {});
}

$("#pre-lista").addEventListener("click", async (e) => {
  const fila = e.target.closest("[data-presu]");
  if (!fila) return;
  const id = fila.dataset.presu;
  const p = presupuestosCache.find((x) => x.id === id);
  if (e.target.closest("[data-presu-enviar]")) return marcarEnviado(id);
  const boton = e.target.closest("[data-presu-accion]");
  if (!boton || !p) return;
  const accion = boton.dataset.presuAccion;
  if (accion === "copiar") {
    try {
      await navigator.clipboard.writeText(linkPresu(p));
      boton.querySelector("span").textContent = "Copiado";
      setTimeout(() => { boton.querySelector("span").textContent = "Copiar link"; }, 1500);
    } catch {
      prompt("Copiá el link del presupuesto:", linkPresu(p));
    }
    marcarEnviado(id);
  } else if (accion === "editar") {
    abrirFormPresu(p);
  } else if (accion === "pedido") {
    irA("pedidos");
    if (!$("#pedido-manual").hidden) cerrarPedidoManual();
    await abrirPedidoManual({
      nombre: p.cliente_nombre,
      email: p.cliente_email,
      lineas: (p.items || []).filter((i) => i.presentacion).map((i) => ({ presentacion: i.presentacion, qty: i.qty, precio: i.precio_unitario })),
    });
    toast("Revisá el pedido y tocá «Cargar pedido». Las líneas libres (como el armado) no entran: no son productos con stock.");
  } else if (accion === "eliminar") {
    if (!await confirmar(`¿Eliminar el presupuesto ${numeroPresu(p.numero)}? El link deja de funcionar.`)) return;
    cargando(boton, true);
    try {
      await api(`/api/admin-presupuestos?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      presupuestosCache = presupuestosCache.filter((x) => x.id !== id);
      renderPresupuestos();
      toast("Presupuesto eliminado");
    } catch (err) {
      cargando(boton, false);
      toast(`⚠️ ${err.message}`);
    }
  }
});

$("#pre-lista").addEventListener("change", async (e) => {
  const select = e.target.closest("[data-presu-estado]");
  if (!select) return;
  const id = select.closest("[data-presu]").dataset.presu;
  const anterior = (presupuestosCache.find((x) => x.id === id) || {}).estado;
  try {
    await cambiarPresu(id, { estado: select.value });
    toast(`Presupuesto ${ESTADOS_PRESU[select.value].toLowerCase()}`);
  } catch (err) {
    select.value = anterior;
    toast(`⚠️ ${err.message}`);
  }
});

// ----- Formulario -----
function opcionesPresu() {
  return `<option value="">Elegí un producto…</option>` + catalogoPresu.map((p) => `<optgroup label="${escapar(p.nombre)}">
      ${presentacionesDe(p).map((x) => `<option value="${escapar(x.id)}" data-precio="${x.precio}" data-nombre="${escapar(`${p.nombre} · ${x.nombre}`)}">${escapar(p.nombre)} · ${escapar(x.nombre)} (lista ${formato.format(x.precio)})</option>`).join("")}
    </optgroup>`).join("");
}

function lineaPresu({ descripcion = "", qty = 1, precio_unitario = "", presentacion = "" } = {}, conProducto = false) {
  const fila = document.createElement("div");
  fila.className = "pre-linea";
  fila.innerHTML = `<div class="pre-linea__detalle">
      ${conProducto || presentacion ? `<select data-pre-pres aria-label="Producto">${opcionesPresu()}</select>` : ""}
      <input data-pre-desc maxlength="160" placeholder="Ej.: Armado de drip bags con su café" aria-label="Detalle" value="${escapar(descripcion)}">
    </div>
    <input data-pre-qty inputmode="numeric" aria-label="Cantidad" value="${escapar(qty)}">
    <input data-pre-precio inputmode="decimal" aria-label="Precio de cada uno" placeholder="$" value="${precio_unitario === "" ? "" : escapar(String(precio_unitario).replace(".", ","))}">
    <span class="pre-linea__sub" data-pre-sub></span>
    <button type="button" class="pm__quitar" data-pre-quitar aria-label="Quitar línea">✕</button>`;
  if (presentacion) fila.querySelector("[data-pre-pres]").value = presentacion;
  $("#pre-lineas").appendChild(fila);
  totalesPresu();
  return fila;
}

function leerLineasPresu() {
  return [...document.querySelectorAll("#pre-lineas .pre-linea")].map((f) => {
    const sel = f.querySelector("[data-pre-pres]");
    return {
      descripcion: f.querySelector("[data-pre-desc]").value.trim(),
      qty: enteroEscrito(f.querySelector("[data-pre-qty]").value),
      precio_unitario: precioEscrito(f.querySelector("[data-pre-precio]").value),
      presentacion: sel && sel.value ? sel.value : undefined,
    };
  });
}

function totalesPresu() {
  const lineas = leerLineasPresu();
  document.querySelectorAll("#pre-lineas .pre-linea").forEach((f, i) => {
    const l = lineas[i];
    f.querySelector("[data-pre-sub]").textContent = l.qty > 0 && l.precio_unitario >= 0 ? formato.format(Math.round(l.qty * l.precio_unitario)) : "—";
  });
  const subtotal = lineas.reduce((t, l) => t + (l.qty > 0 && l.precio_unitario >= 0 ? Math.round(l.qty * l.precio_unitario) : 0), 0);
  const pct = precioEscrito($("#pre-descuento").value) || 0;
  const descuento = Math.round((subtotal * pct) / 100);
  $("#pre-totales").innerHTML = `${descuento ? `<p><span>Subtotal</span><span>${formato.format(subtotal)}</span></p><p><span>Descuento ${pct}%</span><span>-${formato.format(descuento)}</span></p>` : ""}<p class="pre-totales__total"><span>Total</span><span>${formato.format(subtotal - descuento)}</span></p>`;
}

async function asegurarCatalogoPresu() {
  if (catalogoPresu.length) return;
  const { productos } = await api("/api/tienda");
  catalogoPresu = productos.filter((p) => presentacionesDe(p).length);
}

async function abrirFormPresu(p = null, prefill = null) {
  try { await asegurarCatalogoPresu(); } catch (err) { return mensaje("#pre-mensaje", `⚠️ ${err.message}`); }
  presuEditando = p ? p.id : null;
  const src = p || prefill || {};
  $("#pre-titulo").textContent = p ? `Editar presupuesto ${numeroPresu(p.numero)}` : "Nuevo presupuesto";
  $("#pre-nombre").value = src.cliente_nombre || "";
  $("#pre-telefono").value = src.cliente_telefono || "";
  $("#pre-email").value = src.cliente_email || "";
  $("#pre-descuento").value = p ? String(p.descuento_porcentaje).replace(".", ",") : "0";
  $("#pre-validez").value = p ? String(p.validez_dias) : "15";
  $("#pre-notas").value = p ? p.notas || "" : "";
  $("#pre-lineas").innerHTML = "";
  (p ? p.items : []).forEach((i) => lineaPresu(i));
  if (!p) lineaPresu({}, true);
  $("#pre-calc").hidden = true;
  mensaje("#pre-form-mensaje", "");
  $("#pre-form").hidden = false;
  $("#pre-nuevo").hidden = true;
  totalesPresu();
  $("#pre-form").scrollIntoView({ block: "start", behavior: "smooth" });
  $("#pre-nombre").focus({ preventScroll: true });
}

function cerrarFormPresu() {
  $("#pre-form").hidden = true;
  $("#pre-nuevo").hidden = false;
  presuEditando = null;
}

$("#pre-nuevo").addEventListener("click", () => abrirFormPresu());
$("#pre-cancelar").addEventListener("click", cerrarFormPresu);
$("#pre-mas-producto").addEventListener("click", () => lineaPresu({}, true).querySelector("select").focus());
$("#pre-mas-libre").addEventListener("click", () => lineaPresu({}).querySelector("[data-pre-desc]").focus());
$("#pre-lineas").addEventListener("input", totalesPresu);
$("#pre-descuento").addEventListener("input", totalesPresu);
$("#pre-lineas").addEventListener("change", (e) => {
  const sel = e.target.closest("[data-pre-pres]");
  if (!sel) return;
  const op = sel.options[sel.selectedIndex];
  const fila = sel.closest(".pre-linea");
  if (op && op.value) {
    fila.querySelector("[data-pre-desc]").value = op.dataset.nombre;
    fila.querySelector("[data-pre-precio]").value = op.dataset.precio;
  }
  totalesPresu();
});
$("#pre-lineas").addEventListener("click", (e) => {
  const q = e.target.closest("[data-pre-quitar]");
  if (!q) return;
  q.closest(".pre-linea").remove();
  totalesPresu();
});

$("#pre-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#pre-guardar");
  const datos = {
    cliente_nombre: $("#pre-nombre").value.trim(),
    cliente_telefono: $("#pre-telefono").value.trim(),
    cliente_email: $("#pre-email").value.trim(),
    items: leerLineasPresu().filter((l) => l.descripcion || l.precio_unitario),
    descuento_porcentaje: precioEscrito($("#pre-descuento").value) || 0,
    validez_dias: enteroEscrito($("#pre-validez").value) || 15,
    notas: $("#pre-notas").value.trim(),
  };
  if (!datos.cliente_nombre) return mensaje("#pre-form-mensaje", "⚠️ Poné el nombre del cliente");
  if (!datos.items.length) return mensaje("#pre-form-mensaje", "⚠️ Agregá al menos una línea");
  cargando(boton, true);
  try {
    const r = presuEditando
      ? await api("/api/admin-presupuestos", { method: "PATCH", body: JSON.stringify({ id: presuEditando, ...datos }) })
      : await api("/api/admin-presupuestos", { method: "POST", body: JSON.stringify(datos) });
    presupuestosCache = presuEditando
      ? presupuestosCache.map((x) => (x.id === presuEditando ? r.presupuesto : x))
      : [r.presupuesto, ...presupuestosCache];
    cerrarFormPresu();
    renderPresupuestos();
    toast(`✅ Presupuesto ${numeroPresu(r.presupuesto.numero)} guardado. Mandalo por WhatsApp o copiá el link.`);
  } catch (err) {
    mensaje("#pre-form-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(boton, false);
  }
});

// ----- Calculadora del armado (el cliente pone el café) -----
const CAMPOS_CALC = ["cantidad", "merma", "por-hora", "hora", "indirectos", "margen"];
function leerCalcGuardada() {
  try { return JSON.parse(localStorage.getItem("merla-calc-armado") || "{}") || {}; } catch { return {}; }
}
function guardarCalc() {
  const datos = { sinInsumos: [...document.querySelectorAll("#calc-insumos input:not(:checked)")].map((c) => c.value) };
  CAMPOS_CALC.forEach((c) => { datos[c] = $(`#calc-${c}`).value; });
  try { localStorage.setItem("merla-calc-armado", JSON.stringify(datos)); } catch {}
}

async function abrirCalc() {
  $("#pre-calc").hidden = false;
  const guardada = leerCalcGuardada();
  CAMPOS_CALC.forEach((c) => { if (guardada[c] != null) $(`#calc-${c}`).value = guardada[c]; });
  if (!insumosPresu) {
    try {
      const d = await api("/api/admin-config");
      insumosPresu = (d.insumos || []).filter((i) => Number(i.cant_unidad) > 0);
    } catch (err) {
      $("#calc-insumos").innerHTML = `<span class="mensaje">⚠️ ${escapar(err.message)}</span>`;
      return;
    }
  }
  const fuera = new Set(guardada.sinInsumos || insumosPresu.filter((i) => /env[ií]o/i.test(i.nombre)).map((i) => i.id));
  $("#calc-insumos").innerHTML = insumosPresu.map((i) => `<label class="pre-calc__insumo"><input type="checkbox" value="${escapar(i.id)}" data-costo="${Number(i.costo) * Number(i.cant_unidad)}"${fuera.has(i.id) ? "" : " checked"}> ${escapar(i.nombre)} <b>${formato.format(Number(i.costo) * Number(i.cant_unidad))}</b></label>`).join("") || `<span class="panel__hint">No hay insumos cargados en Ajustes → Precios.</span>`;
  calcularArmado();
  $("#pre-calc").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

let precioArmado = null;
function calcularArmado() {
  const num = (id) => precioEscrito($(`#calc-${id}`).value) || 0;
  const cantidad = enteroEscrito($("#calc-cantidad").value) || 0;
  const insumos = [...document.querySelectorAll("#calc-insumos input:checked")].reduce((t, c) => t + Number(c.dataset.costo), 0);
  const merma = (insumos * num("merma")) / 100;
  const manoDeObra = num("por-hora") > 0 ? num("hora") / num("por-hora") : 0;
  const base = insumos + merma + manoDeObra;
  const indirectos = (base * num("indirectos")) / 100;
  const costo = base + indirectos;
  const margen = Math.min(num("margen"), 95);
  precioArmado = Math.ceil(costo / (1 - margen / 100) / 10) * 10;
  const fila = (t, v, fuerte = false) => `<p${fuerte ? ' class="fuerte"' : ""}><span>${t}</span><span>${v}</span></p>`;
  $("#calc-resultado").innerHTML =
    fila("Insumos", formato.format(insumos)) +
    fila(`Merma (${num("merma")}%)`, formato.format(merma)) +
    fila("Mano de obra", formato.format(manoDeObra)) +
    fila(`Gastos indirectos (${num("indirectos")}%)`, formato.format(indirectos)) +
    fila("Costo por drip bag", formato.format(costo), true) +
    fila(`Precio por drip bag (margen ${margen}%)`, formato.format(precioArmado), true) +
    (cantidad ? fila(`Total por ${cantidad} drip bags`, formato.format(precioArmado * cantidad), true) : "");
}

$("#pre-calc-abrir").addEventListener("click", abrirCalc);
$("#pre-calc-cerrar").addEventListener("click", () => { $("#pre-calc").hidden = true; });
$("#pre-calc").addEventListener("input", () => { calcularArmado(); guardarCalc(); });
$("#pre-calc").addEventListener("change", () => { calcularArmado(); guardarCalc(); });
$("#pre-calc-agregar").addEventListener("click", () => {
  calcularArmado();
  const cantidad = enteroEscrito($("#calc-cantidad").value) || 0;
  if (!cantidad || !precioArmado) return toast("⚠️ Completá la cantidad y los valores");
  lineaPresu({ descripcion: "Armado de drip bags con su café (filtro, sobre, etiquetas y armado)", qty: cantidad, precio_unitario: precioArmado });
  $("#pre-calc").hidden = true;
  toast(`Agregado: ${cantidad} × ${formato.format(precioArmado)}`);
});

// ===== CRM / Clientes =====
// Directorio unificado de minoristas, mayoristas y cafeterías. Cruza
// `clientes`, `pedidos` y `presupuestos` en el servidor (admin-clientes.js) y
// permite gestionar etapas, notas, puntos, próximos contactos y WhatsApp.
let clientesCache = [];
let clientesResumen = { total: 0, seguimiento: 0, recompra: 0, b2b: 0, puntos: 0, vip: 0 };
let clientesTieneMigracion = true;
let segmentoClientes = "todos";
let filtroEtapaCliente = "todas";
let busquedaClientes = "";
let clienteAbierto = null; // `clave` del cliente abierto en el panel lateral
let clienteDetalleDatos = { pedidos: [], presupuestos: [], interacciones: [], cargando: false };
let clienteEditando = false;

const CLI_TIPOS = { minorista: "Minorista", mayorista: "Mayorista", cafeteria: "Cafetería", evento: "Evento / Empresa" };
const CLI_ETAPAS = { prospecto: "Prospecto", contactado: "Contactado", muestra: "Muestra enviada", presupuestado: "Presupuestado", cliente: "Cliente", inactivo: "Inactivo" };
const CLI_INTER = { nota: "📝 Nota", whatsapp: "💬 WhatsApp", llamada: "📞 Llamada", mail: "✉️ Mail", muestra: "☕ Muestra" };

function telWhatsapp(tel) {
  let d = String(tel || "").replace(/\D/g, "");
  if (!d) return "";
  if (!d.startsWith("54")) {
    d = d.replace(/^0/, "");
    if (d.length > 10) d = d.replace(/^(\d{2,4})15/, "$1");
    d = "549" + d;
  }
  return d;
}

// Plantillas de WhatsApp personalizadas según el historial real del cliente
function plantillasWhatsApp(c) {
  const pila = (c.nombre || "").trim().split(/\s+/)[0] || "";
  const saludo = pila ? `¡Hola ${pila}!` : "¡Hola!";
  const fav = c.favoritos && c.favoritos[0] ? c.favoritos[0].nombre : "";
  const lista = [];
  if (c.presupuestoPendiente) {
    lista.push({
      id: "presu",
      etiqueta: `Seguimiento presupuesto ${numeroPresu(c.presupuestoPendiente.numero)}`,
      texto: `${saludo} ¿Cómo andás? Te escribo por el presupuesto ${numeroPresu(c.presupuestoPendiente.numero)} de Merla Coffee que te pasé hace unos días. ¿Pudiste verlo o tenés alguna duda?`,
    });
  }
  if (c.etapa === "muestra") {
    lista.push({
      id: "muestra",
      etiqueta: "Seguimiento de muestra",
      texto: `${saludo} ¿Cómo resultó la muestra de drip bags de Merla Coffee? Cuando quieras lo charlamos y armamos una propuesta a medida.`,
    });
  }
  if (c.segmentos && c.segmentos.puntos) {
    lista.push({
      id: "puntos",
      etiqueta: `Avisar ${c.puntos} pts Club Merla`,
      texto: `${saludo} Te escribo de Merla Coffee ☕ Te aviso que ya juntaste ${c.puntos} puntos Club Merla y podés canjear ${formato.format(CONFIG.fidelidad.canjeDescuento)} OFF en tu próximo pedido en merlacoffee.com.ar`,
    });
  }
  if (c.cantidadPedidos > 0) {
    lista.push({
      id: "recompra",
      etiqueta: fav ? `Recompra (${fav})` : "Recordatorio de recompra",
      texto: fav
        ? `${saludo} ¿Cómo venís de café? ☕ Te escribo de Merla Coffee porque hace un tiempo probaste ${fav} y tenemos lotes frescos disponibles en merlacoffee.com.ar`
        : `${saludo} ¿Cómo venís de café? ☕ Te escribo de Merla Coffee para contarte que tenemos lotes frescos de drip bags disponibles en merlacoffee.com.ar`,
    });
  }
  lista.push({
    id: "libre",
    etiqueta: "Mensaje libre",
    texto: `${saludo} Te escribo de Merla Coffee ☕ `,
  });
  return lista;
}

function linkWaCliente(c, texto) {
  const tel = telWhatsapp(c.telefono);
  return `https://wa.me/${tel}?text=${encodeURIComponent(texto || "")}`;
}

async function cargarClientes({ silencioso = false } = {}) {
  if (!silencioso && !clientesCache.length) esqueletoSiVacio("#cli-lista", 5);
  try {
    const d = await api("/api/admin-clientes");
    clientesCache = Array.isArray(d.clientes) ? d.clientes : [];
    clientesResumen = d.resumen || clientesResumen;
    clientesTieneMigracion = d.tieneMigracion !== false;
    if (!silencioso) {
      mensaje("#cli-mensaje", clientesTieneMigracion ? "" : "⚠️ Corré supabase/migracion-crm.sql en Supabase para guardar notas, etapas y seguimientos. Mientras tanto podés ver el directorio armado desde tus pedidos.");
    }
    renderClientes();
    renderInicio();
  } catch (err) {
    if (!silencioso) mensaje("#cli-mensaje", `⚠️ ${err.message}`);
  }
}

function clientesFiltrados() {
  let lista = clientesCache;
  if (segmentoClientes !== "todos") {
    lista = lista.filter((c) => c.segmentos && c.segmentos[segmentoClientes]);
  }
  if (filtroEtapaCliente !== "todas") {
    lista = lista.filter((c) => c.etapa === filtroEtapaCliente);
  }
  const q = busquedaClientes.trim().toLowerCase();
  if (q) {
    lista = lista.filter((c) => [
      c.nombre, c.empresa, c.email, c.telefono, c.instagram, c.ciudad, c.provincia,
      (c.etiquetas || []).join(" "), (c.favoritos || []).map((f) => f.nombre).join(" "),
    ].join(" ").toLowerCase().includes(q));
  }
  return lista;
}

function filaCliente(c) {
  const titulo = c.empresa ? `${c.empresa} · ${c.nombre}` : c.nombre;
  const sub = [
    c.email || c.telefono || (c.instagram ? `@${c.instagram}` : ""),
    c.ciudad,
    c.favoritos && c.favoritos[0] ? `☕ ${c.favoritos[0].nombre}` : "",
  ].filter(Boolean).join(" · ");

  const chips = [];
  if (c.segmentos.seguimiento) {
    chips.push(`<span class="cli-chip cli-chip--alerta">⏰ ${c.presupuestoPendiente ? `Presu ${numeroPresu(c.presupuestoPendiente.numero)} (${c.presupuestoPendiente.dias}d)` : `Seguir ${escapar(c.proximo_contacto || "hoy")}`}</span>`);
  }
  if (c.tipo !== "minorista") chips.push(`<span class="cli-chip cli-chip--b2b">${escapar(CLI_TIPOS[c.tipo] || c.tipo)}</span>`);
  if (c.etapa && c.etapa !== "cliente") chips.push(`<span class="cli-chip">${escapar(CLI_ETAPAS[c.etapa] || c.etapa)}</span>`);
  if (c.segmentos.vip) chips.push(`<span class="cli-chip cli-chip--vip">VIP</span>`);
  if (c.segmentos.puntos) chips.push(`<span class="cli-chip cli-chip--puntos">⭐ ${c.puntos} pts</span>`);
  for (const tag of (c.etiquetas || []).slice(0, 2)) chips.push(`<span class="cli-chip">#${escapar(tag)}</span>`);

  const actividad = c.ultimaCompra
    ? `${c.cantidadPedidos} compra${c.cantidadPedidos === 1 ? "" : "s"} · hace ${c.diasSinComprar}d`
    : c.presupuestosCount
      ? `${c.presupuestosCount} presu.`
      : "Sin compras";

  return `<article class="cli-fila${c.segmentos.seguimiento ? " cli-fila--alerta" : ""}${c.clave === clienteAbierto ? " cli-fila--abierto" : ""}" data-cli-abrir="${escapar(c.clave)}" tabindex="0">
      <div class="cli-fila__nombre">
        ${avatar(titulo)}
        <strong>${escapar(titulo)}</strong>
        <small>${escapar(sub || "Sin datos de contacto")}</small>
      </div>
      <div class="cli-fila__chips">${chips.join("")}</div>
      <div class="cli-fila__num">
        <strong>${c.gastado ? formato.format(c.gastado) : "—"}</strong>
        <small>${escapar(actividad)}</small>
      </div>
    </article>`;
}

function renderClientes() {
  const cont = $("#cli-lista");
  if (!cont) return;
  document.querySelectorAll("#cli-segmentos [data-seg]").forEach((b) => {
    const seg = b.dataset.seg;
    b.classList.toggle("etapa-activa", seg === segmentoClientes);
    const badge = b.querySelector("[data-seg-cuenta]");
    if (badge) {
      const n = seg === "todos" ? clientesResumen.total : (clientesResumen[seg] || 0);
      badge.textContent = n || "";
      badge.hidden = !n;
    }
  });

  const lista = clientesFiltrados();
  if (!lista.length) {
    cont.innerHTML = busquedaClientes
      ? estadoVacio({ icono: "a-clientes", titulo: "Sin resultados", texto: `Ningún contacto coincide con “${escapar(busquedaClientes)}”.` })
      : estadoVacio({ icono: "a-clientes", titulo: "Nadie en este segmento", texto: "Cuando algún contacto cumpla la condición, aparece acá." });
  } else {
    cont.innerHTML = lista.map(filaCliente).join("");
  }
  if (clienteAbierto) renderClienteDetalle();
}

function clienteActual() {
  return clientesCache.find((c) => c.clave === clienteAbierto) || null;
}

async function abrirClienteDetalle(clave) {
  clienteAbierto = clave;
  clienteEditando = false;
  const c = clienteActual();
  if (!c) return;
  $("#cli-detalle").hidden = false;
  clienteDetalleDatos = { pedidos: [], presupuestos: [], interacciones: [], cargando: true };
  renderClientes();
  try {
    const qp = new URLSearchParams({ detalle: "1" });
    if (c.id) qp.set("id", c.id);
    if (c.email) qp.set("email", c.email);
    if (c.telefono) qp.set("tel", c.telefono);
    if (!c.email && !c.telefono && c.nombre) qp.set("nombre", c.nombre);
    const d = await api(`/api/admin-clientes?${qp.toString()}`);
    if (clienteAbierto !== clave) return;
    clienteDetalleDatos = {
      pedidos: d.pedidos || [],
      presupuestos: d.presupuestos || [],
      interacciones: d.interacciones || [],
      cargando: false,
    };
  } catch {
    clienteDetalleDatos.cargando = false;
  }
  renderClienteDetalle();
}

function cerrarClienteDetalle() {
  clienteAbierto = null;
  clienteEditando = false;
  $("#cli-detalle").hidden = true;
  renderClientes();
}

function renderClienteDetalle() {
  const c = clienteActual();
  const caja = $("#cli-detalle-cuerpo");
  if (!c || !caja) { $("#cli-detalle").hidden = true; return; }

  const plantillas = plantillasWhatsApp(c);
  const favsHtml = c.favoritos && c.favoritos.length
    ? `<div class="cli-fila__chips">${c.favoritos.map((f) => `<span class="cli-chip cli-chip--vip">☕ ${escapar(f.nombre)} (${f.unidades} u.)</span>`).join("")}</div>`
    : `<p class="cli-ficha__sub">Todavía sin compras para calcular preferencias.</p>`;

  const contactoLinea = [
    c.email,
    c.telefono && `Tel ${c.telefono}`,
    c.instagram && `@${c.instagram}`,
    [c.ciudad, c.provincia].filter(Boolean).join(", "),
  ].filter(Boolean).join(" · ");

  // Timeline unificada: interacciones + pedidos + presupuestos ordenados por fecha
  const eventos = [];
  for (const it of clienteDetalleDatos.interacciones || []) {
    eventos.push({
      tipo: "inter",
      fecha: it.creado,
      html: `<div class="cli-evento cli-evento--inter">
          <div class="cli-evento__top">
            <strong>${escapar(CLI_INTER[it.tipo] || it.tipo)}</strong>
            <span>${new Date(it.creado).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" })}
              <button type="button" class="p-btn p-texto p-sm" style="height:auto" data-cli-borrar-inter="${escapar(it.id)}" title="Borrar nota">✕</button>
            </span>
          </div>
          <div class="cli-evento__texto">${escapar(it.texto)}</div>
        </div>`,
    });
  }
  for (const p of clienteDetalleDatos.pedidos || []) {
    const itemsTxt = (p.items || []).map((i) => `${i.qty}× ${i.nombre}`).join(" · ");
    eventos.push({
      tipo: "pedido",
      fecha: p.creado,
      html: `<div class="cli-evento cli-evento--pedido" data-cli-ver-pedido="${escapar(p.id)}">
          <div class="cli-evento__top">
            <strong>🧾 Pedido ${escapar(numeroDe(p))} · ${formato.format(p.total || 0)}</strong>
            <span>${escapar(p.estado)} · ${new Date(p.creado).toLocaleDateString("es-AR", { dateStyle: "medium" })}</span>
          </div>
          <div class="cli-evento__texto">${escapar(itemsTxt || CANALES[p.origen] || p.origen)}</div>
        </div>`,
    });
  }
  for (const pr of clienteDetalleDatos.presupuestos || []) {
    eventos.push({
      tipo: "presupuesto",
      fecha: pr.creado,
      html: `<div class="cli-evento cli-evento--presupuesto">
          <div class="cli-evento__top">
            <strong>📄 Presupuesto ${escapar(numeroPresu(pr.numero))} · ${formato.format(pr.total || 0)}</strong>
            <span>${escapar(ESTADOS_PRESU[pr.estado] || pr.estado)} · ${new Date(pr.creado).toLocaleDateString("es-AR", { dateStyle: "medium" })}</span>
          </div>
          <div class="cli-evento__texto"><a href="${escapar(linkPresu(pr))}" target="_blank" rel="noopener">Abrir presupuesto ↗</a></div>
        </div>`,
    });
  }
  eventos.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));

  const editorHtml = clienteEditando ? `
    <form class="cli-edit-form" id="cli-edit-form">
      <div class="cli-controles">
        <label>Nombre<input id="ce-nombre" maxlength="120" value="${escapar(c.nombre)}"></label>
        <label>Empresa<input id="ce-empresa" maxlength="120" value="${escapar(c.empresa)}"></label>
      </div>
      <div class="cli-controles">
        <label>Tipo<select id="ce-tipo">${Object.entries(CLI_TIPOS).map(([k, v]) => `<option value="${k}"${c.tipo === k ? " selected" : ""}>${v}</option>`).join("")}</select></label>
        <label>Teléfono<input id="ce-tel" maxlength="40" value="${escapar(c.telefono)}"></label>
      </div>
      <div class="cli-controles">
        <label>Email<input id="ce-email" type="email" maxlength="160" value="${escapar(c.email)}"></label>
        <label>Instagram<input id="ce-ig" maxlength="60" value="${escapar(c.instagram)}"></label>
      </div>
      <div class="cli-controles">
        <label>Ciudad<input id="ce-ciudad" maxlength="80" value="${escapar(c.ciudad)}"></label>
        <label>Provincia<input id="ce-provincia" maxlength="80" value="${escapar(c.provincia)}"></label>
      </div>
      <label>Etiquetas (separadas por coma)<input id="ce-etiquetas" maxlength="200" value="${escapar((c.etiquetas || []).join(", "))}"></label>
      <label>Notas fijas<textarea id="ce-notas" rows="2" maxlength="2000">${escapar(c.notas)}</textarea></label>
      <div class="pre-botones">
        <button type="button" class="p-btn p-sec p-sm" data-cli-accion="cerrar-editar">Cancelar</button>
        <button type="submit" class="p-btn p-pri p-sm" id="ce-guardar">Guardar</button>
      </div>
    </form>` : "";

  caja.innerHTML = `<div class="cli-ficha">
      <div class="cli-ficha__head">
        <h3>${escapar(c.empresa ? `${c.empresa} · ${c.nombre}` : c.nombre)}</h3>
        <p class="cli-ficha__sub">${escapar(contactoLinea || "Sin datos de contacto")}</p>
        ${c.notas ? `<p class="cli-ficha__sub">📌 ${escapar(c.notas)}</p>` : ""}
        ${(c.etiquetas || []).length ? `<div class="cli-fila__chips">${c.etiquetas.map((t) => `<span class="cli-chip">#${escapar(t)}</span>`).join("")}</div>` : ""}
      </div>

      <div class="cli-ficha__kpis">
        <div class="cli-kpi"><span>Total comprado</span><strong>${formato.format(c.gastado || 0)}</strong></div>
        <div class="cli-kpi"><span>Pedidos · ticket</span><strong>${c.cantidadPedidos}${c.ticketPromedio ? ` · ${formato.format(c.ticketPromedio)}` : ""}</strong></div>
        <div class="cli-kpi"><span>Última compra</span><strong>${c.ultimaCompra ? `Hace ${c.diasSinComprar} d` : "—"}</strong></div>
        <div class="cli-kpi"><span>Club Merla</span><strong>⭐ ${c.puntos} pts</strong></div>
      </div>

      <div class="cli-ficha__acciones">
        ${c.telefono ? `<div class="cli-wa-box">
          <select id="cli-wa-tpl" aria-label="Plantilla de WhatsApp">${plantillas.map((pl, i) => `<option value="${i}">${escapar(pl.etiqueta)}</option>`).join("")}</select>
          <a class="p-btn p-pri p-sm" id="cli-wa-btn" href="${escapar(linkWaCliente(c, plantillas[0].texto))}" target="_blank" rel="noopener"><svg class="ico"><use href="#a-chat"/></svg>WhatsApp</a>
        </div>` : ""}
        <button type="button" class="p-btn p-sec p-sm" data-cli-accion="presupuesto"><svg class="ico"><use href="#a-presupuesto"/></svg>Nuevo presupuesto</button>
        <button type="button" class="p-btn p-sec p-sm" data-cli-accion="pedido"><svg class="ico"><use href="#a-mas-uno"/></svg>Nuevo pedido</button>
        <button type="button" class="p-btn p-sec p-sm" data-cli-accion="editar">${clienteEditando ? "Cerrar edición" : "Editar ficha"}</button>
        ${c.id && c.cantidadPedidos === 0 ? `<button type="button" class="p-btn p-texto p-sm" data-cli-accion="eliminar"><svg class="ico"><use href="#a-tacho"/></svg>Eliminar</button>` : ""}
      </div>

      ${editorHtml}

      <div class="cli-sec">
        <h4>Seguimiento comercial</h4>
        <div class="cli-controles">
          <label>Etapa
            <select id="cli-det-etapa">${Object.entries(CLI_ETAPAS).map(([k, v]) => `<option value="${k}"${c.etapa === k ? " selected" : ""}>${v}</option>`).join("")}</select>
          </label>
          <label>Próximo contacto
            <input id="cli-det-proximo" type="date" value="${escapar(c.proximo_contacto ? String(c.proximo_contacto).slice(0, 10) : "")}">
          </label>
        </div>
      </div>

      <div class="cli-sec">
        <h4>Cafés favoritos</h4>
        ${favsHtml}
      </div>

      <div class="cli-sec">
        <h4>Ajustar puntos Club Merla</h4>
        <form class="cli-puntos-form" id="cli-puntos-form">
          <input id="cli-pts-delta" type="number" step="1" placeholder="+50 / -50" required aria-label="Puntos a sumar o restar">
          <input id="cli-pts-motivo" maxlength="200" placeholder="Motivo (ej. promo Instagram)" aria-label="Motivo del ajuste">
          <button type="submit" class="p-btn p-sec p-sm" id="cli-pts-btn">Aplicar</button>
        </form>
      </div>

      <div class="cli-sec">
        <h4>Registrar interacción</h4>
        <form class="cli-inter-form" id="cli-inter-form">
          <div class="cli-inter-form__top">
            <select id="cli-inter-tipo" aria-label="Tipo de interacción">${Object.entries(CLI_INTER).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
            <input id="cli-inter-proximo" type="date" value="${escapar(c.proximo_contacto ? String(c.proximo_contacto).slice(0, 10) : "")}" title="Actualizar próximo contacto (opcional)" aria-label="Próximo contacto">
          </div>
          <textarea id="cli-inter-texto" rows="2" maxlength="1000" required placeholder="Ej.: Le mandé muestras de Brasil y Colombia, volver a escribirle el jueves."></textarea>
          <div class="pre-botones"><button type="submit" class="p-btn p-pri p-sm" id="cli-inter-btn">Guardar en historial</button></div>
        </form>
      </div>

      <div class="cli-sec">
        <h4>Historial (${eventos.length})</h4>
        <div class="cli-timeline">
          ${clienteDetalleDatos.cargando ? `<p class="cli-ficha__sub">Cargando historial…</p>` : eventos.length ? eventos.map((e) => e.html).join("") : `<p class="cli-ficha__sub">Sin movimientos todavía.</p>`}
        </div>
      </div>
    </div>`;

  // Actualiza el link de WhatsApp cuando cambia la plantilla elegida
  const selWa = $("#cli-wa-tpl");
  if (selWa) {
    selWa.addEventListener("change", () => {
      const pl = plantillas[Number(selWa.value)] || plantillas[0];
      $("#cli-wa-btn").href = linkWaCliente(c, pl.texto);
    });
  }
}

// Eventos de la vista Clientes
$("#cli-nuevo").addEventListener("click", () => {
  const form = $("#cli-form");
  form.hidden = !form.hidden;
  if (!form.hidden) {
    form.reset();
    mensaje("#cli-form-mensaje", "");
    $("#cli-nombre").focus();
  }
});
$("#cli-cancelar").addEventListener("click", () => { $("#cli-form").hidden = true; });
$("#cli-reload").addEventListener("click", () => cargarClientes());

$("#cli-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#cli-guardar");
  cargando(btn, true);
  mensaje("#cli-form-mensaje", "");
  try {
    const r = await api("/api/admin-clientes", {
      method: "POST",
      body: JSON.stringify({
        nombre: $("#cli-nombre").value.trim(),
        empresa: $("#cli-empresa").value.trim(),
        tipo: $("#cli-tipo").value,
        etapa: $("#cli-etapa").value,
        telefono: $("#cli-telefono").value.trim(),
        email: $("#cli-email").value.trim(),
        instagram: $("#cli-instagram").value.trim(),
        ciudad: $("#cli-ciudad").value.trim(),
        proximo_contacto: $("#cli-proximo").value || null,
        etiquetas: $("#cli-etiquetas").value,
        notas: $("#cli-notas").value.trim(),
      }),
    });
    $("#cli-form").reset();
    $("#cli-form").hidden = true;
    await cargarClientes({ silencioso: true });
    toast(`✅ Contacto guardado`);
    if (r.cliente && r.cliente.id) abrirClienteDetalle(r.cliente.id);
  } catch (err) {
    mensaje("#cli-form-mensaje", `⚠️ ${err.message}`);
  } finally {
    cargando(btn, false);
  }
});

$("#cli-segmentos").addEventListener("click", (e) => {
  const b = e.target.closest("[data-seg]");
  if (!b) return;
  segmentoClientes = b.dataset.seg;
  renderClientes();
});
$("#cli-etapa-filtro").addEventListener("change", (e) => {
  filtroEtapaCliente = e.target.value;
  renderClientes();
});
$("#cli-buscar").addEventListener("input", (e) => {
  busquedaClientes = e.target.value;
  $("#cli-buscar-limpiar").hidden = !busquedaClientes;
  renderClientes();
});
$("#cli-buscar-limpiar").addEventListener("click", () => {
  busquedaClientes = "";
  $("#cli-buscar").value = "";
  $("#cli-buscar-limpiar").hidden = true;
  renderClientes();
  $("#cli-buscar").focus();
});

$("#cli-lista").addEventListener("click", (e) => {
  const fila = e.target.closest("[data-cli-abrir]");
  if (fila) abrirClienteDetalle(fila.dataset.cliAbrir);
});
$("#cli-lista").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const fila = e.target.closest("[data-cli-abrir]");
  if (fila) { e.preventDefault(); abrirClienteDetalle(fila.dataset.cliAbrir); }
});
$("#cli-detalle").addEventListener("click", async (e) => {
  if (e.target.closest("[data-cerrar-cli-detalle]")) return cerrarClienteDetalle();
  const verPed = e.target.closest("[data-cli-ver-pedido]");
  if (verPed) {
    cerrarClienteDetalle();
    irA("pedidos");
    abrirDetalle(verPed.dataset.cliVerPedido);
    return;
  }
  const borrarInter = e.target.closest("[data-cli-borrar-inter]");
  if (borrarInter) {
    if (!await confirmar("¿Borrar esta nota del historial?")) return;
    api(`/api/admin-clientes?interaccion_id=${encodeURIComponent(borrarInter.dataset.cliBorrarInter)}`, { method: "DELETE" })
      .then(() => abrirClienteDetalle(clienteAbierto))
      .catch((err) => toast(`⚠️ ${err.message}`));
    return;
  }
  const acc = e.target.closest("[data-cli-accion]");
  if (!acc) return;
  const c = clienteActual();
  if (!c) return;
  const a = acc.dataset.cliAccion;
  if (a === "editar" || a === "cerrar-editar") {
    clienteEditando = a === "editar" ? !clienteEditando : false;
    renderClienteDetalle();
  } else if (a === "presupuesto") {
    cerrarClienteDetalle();
    irA("presupuestos");
    abrirFormPresu(null, {
      cliente_nombre: c.empresa ? `${c.empresa} (${c.nombre})` : c.nombre,
      cliente_telefono: c.telefono,
      cliente_email: c.email,
    });
  } else if (a === "pedido") {
    cerrarClienteDetalle();
    irA("pedidos");
    if (!$("#pedido-manual").hidden) cerrarPedidoManual();
    abrirPedidoManual({
      nombre: c.empresa ? `${c.empresa} (${c.nombre})` : c.nombre,
      email: c.email,
      origen: c.tipo === "minorista" ? "directa" : "mayorista",
    });
  } else if (a === "eliminar") {
    if (!await confirmar(`¿Eliminar a «${c.nombre}» del CRM?`)) return;
    api(`/api/admin-clientes?id=${encodeURIComponent(c.id)}`, { method: "DELETE" })
      .then(() => { cerrarClienteDetalle(); cargarClientes({ silencioso: true }); toast("Contacto eliminado"); })
      .catch((err) => toast(`⚠️ ${err.message}`));
  }
});

// Guardado rápido de Etapa y Próximo contacto desde el panel lateral
$("#cli-detalle").addEventListener("change", async (e) => {
  if (e.target.id !== "cli-det-etapa" && e.target.id !== "cli-det-proximo") return;
  const c = clienteActual();
  if (!c) return;
  const payload = {
    id: c.id,
    nombre: c.nombre,
    email: c.email,
    telefono: c.telefono,
    tipo: c.tipo,
    [e.target.id === "cli-det-etapa" ? "etapa" : "proximo_contacto"]: e.target.value || null,
  };
  try {
    const r = await api("/api/admin-clientes", { method: "PATCH", body: JSON.stringify(payload) });
    await cargarClientes({ silencioso: true });
    if (r.cliente && r.cliente.id) clienteAbierto = r.cliente.id;
    renderClienteDetalle();
    toast("✅ Seguimiento guardado");
  } catch (err) {
    toast(`⚠️ ${err.message}`);
  }
});

$("#cli-detalle").addEventListener("submit", async (e) => {
  const c = clienteActual();
  if (!c) return;
  if (e.target.id === "cli-edit-form") {
    e.preventDefault();
    const btn = $("#ce-guardar");
    cargando(btn, true);
    try {
      const r = await api("/api/admin-clientes", {
        method: "PATCH",
        body: JSON.stringify({
          id: c.id,
          nombre: $("#ce-nombre").value.trim(),
          empresa: $("#ce-empresa").value.trim(),
          tipo: $("#ce-tipo").value,
          telefono: $("#ce-tel").value.trim(),
          email: $("#ce-email").value.trim(),
          instagram: $("#ce-ig").value.trim(),
          ciudad: $("#ce-ciudad").value.trim(),
          provincia: $("#ce-provincia").value.trim(),
          etiquetas: $("#ce-etiquetas").value,
          notas: $("#ce-notas").value.trim(),
        }),
      });
      clienteEditando = false;
      await cargarClientes({ silencioso: true });
      if (r.cliente && r.cliente.id) clienteAbierto = r.cliente.id;
      renderClienteDetalle();
      toast("✅ Ficha actualizada");
    } catch (err) {
      toast(`⚠️ ${err.message}`);
      cargando(btn, false);
    }
  } else if (e.target.id === "cli-inter-form") {
    e.preventDefault();
    const btn = $("#cli-inter-btn");
    cargando(btn, true);
    try {
      const r = await api("/api/admin-clientes", {
        method: "POST",
        body: JSON.stringify({
          accion: "interaccion",
          cliente_id: c.id,
          nombre: c.nombre,
          email: c.email,
          telefono: c.telefono,
          tipo: $("#cli-inter-tipo").value,
          texto: $("#cli-inter-texto").value.trim(),
          proximo_contacto: $("#cli-inter-proximo").value || null,
        }),
      });
      await cargarClientes({ silencioso: true });
      const nuevaClave = (r.cliente && r.cliente.id) || clienteAbierto;
      await abrirClienteDetalle(nuevaClave);
      toast("✅ Interacción guardada");
    } catch (err) {
      toast(`⚠️ ${err.message}`);
      cargando(btn, false);
    }
  } else if (e.target.id === "cli-puntos-form") {
    e.preventDefault();
    const delta = Number($("#cli-pts-delta").value);
    const motivo = $("#cli-pts-motivo").value.trim();
    if (!delta) return;
    if (!await confirmar(`¿${delta > 0 ? "Sumar" : "Restar"} ${Math.abs(delta)} puntos Club Merla a ${c.nombre}?`)) return;
    const btn = $("#cli-pts-btn");
    cargando(btn, true);
    try {
      const r = await api("/api/admin-clientes", {
        method: "POST",
        body: JSON.stringify({
          accion: "puntos",
          cliente_id: c.id,
          nombre: c.nombre,
          email: c.email,
          telefono: c.telefono,
          delta,
          motivo,
        }),
      });
      await cargarClientes({ silencioso: true });
      const nuevaClave = (r.cliente && r.cliente.id) || clienteAbierto;
      await abrirClienteDetalle(nuevaClave);
      toast(`⭐ Saldo actualizado: ${r.puntos} puntos`);
    } catch (err) {
      toast(`⚠️ ${err.message}`);
      cargando(btn, false);
    }
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && clienteAbierto) cerrarClienteDetalle();
});

// ===== Tabs de gestión =====
// Precios, Envío y Mercado Pago se alimentan de los mismos dos endpoints
// (admin-precios + admin-config), así que comparten `cargarPrecios`, que llena
// los campos de las tres vistas (están en el DOM aunque la pestaña esté oculta).
// `grupo`: las que comparten datos se cargan una sola vez entre las tres.
const TABS = {
  "tab-productos": { vista: "vista-productos", cargar: cargarProductos, cargado: false },
  "tab-precios": { vista: "vista-precios", cargar: cargarPrecios, grupo: "config", cargado: false },
  "tab-envio": { vista: "vista-envio", cargar: cargarPrecios, grupo: "config", cargado: false },
  "tab-mercadopago": { vista: "vista-mercadopago", cargar: cargarPrecios, grupo: "config", cargado: false },
  "tab-cupones": { vista: "vista-cupones", cargar: cargarCupones, cargado: false },
  "tab-resenas": { vista: "vista-resenas", cargar: cargarResenas, cargado: false },
  "tab-avisos": { vista: "vista-avisos", cargar: cargarAvisos, cargado: false },
  "tab-presupuestos": { vista: "vista-presupuestos", cargar: cargarPresupuestos, cargado: false },
  "tab-clientes": { vista: "vista-clientes", cargar: cargarClientes, cargado: false },
  "tab-gastos": { vista: "vista-gastos", cargar: cargarGastos, cargado: false },
};

// Marca (o desmarca) todas las pestañas de un grupo de una vez
function marcarGrupo(grupo, cargado) {
  for (const t of Object.values(TABS)) if (t.grupo === grupo) t.cargado = cargado;
}

// Un cambio de producto o de costos invalida las tres vistas de configuración
function invalidarPrecios() {
  marcarGrupo("config", false);
}

function activarTab(tabId) {
  if (TABS_AJUSTES.includes(tabId)) tabAjustes = tabId;
  for (const [id, t] of Object.entries(TABS)) {
    const activa = id === tabId;
    $("#" + id).classList.toggle("tab-activo", activa);
    $("#" + t.vista).hidden = !activa;
  }
  const t = TABS[tabId];
  if (!t.cargado) {
    t.cargar();
    if (t.grupo) marcarGrupo(t.grupo, true); else t.cargado = true;
  }
}

Object.keys(TABS).forEach((id) => $("#" + id).addEventListener("click", () => activarTab(id)));

// ===== Probar mails =====
$("#mails-probar").addEventListener("click", async () => {
  const boton = $("#mails-probar");
  const estado = $("#mails-estado");
  cargando(boton, true);
  estado.hidden = false;
  estado.textContent = "Mandando un mail de prueba…";
  try {
    const r = await api("/api/admin-mail", { method: "POST", body: JSON.stringify({ tipo: "prueba" }) });
    estado.innerHTML = r.ok
      ? `✅ Salió un mail de prueba a <strong>${escapar(r.para)}</strong>. Si llega, los mails funcionan.`
      : `⚠️ El mail no salió. ${escapar(r.explicacion || "")}<br><small>Respuesta de Brevo: ${escapar(r.motivo || "sin detalle")}</small>`;
  } catch (err) {
    estado.textContent = `⚠️ ${err.message}`;
  } finally {
    cargando(boton, false);
  }
});

// ===== Gastos =====
// Lo que se paga para el negocio. Insights los resta de lo cobrado (caja del
// período). OJO: no es la "contribución" (que ya descuenta el costo de lo
// vendido): son dos miradas distintas y no se suman.
const CATEGORIAS_GASTO = [
  ["materia_prima", "Café (materia prima)"],
  ["insumos", "Sobres, cajas y packaging"],
  ["envios", "Envíos y correo"],
  ["publicidad", "Publicidad"],
  ["servicios", "Servicios y apps"],
  ["otros", "Otros"],
];
const nombreCategoriaGasto = (c) => (CATEGORIAS_GASTO.find(([k]) => k === c) || [c, c])[1];
let gastosCache = null;     // null = todavía no se cargaron
let gastosFaltaMigracion = false;
let gastoEditando = null; // id del gasto que se está corrigiendo en el formulario

async function cargarGastos() {
  if (!gastosCache) esqueletoSiVacio("#gastos-lista", 4, "baja");
  try {
    const { gastos } = await api("/api/admin-gastos");
    gastosCache = gastos || [];
    gastosFaltaMigracion = false;
  } catch (err) {
    gastosCache = [];
    gastosFaltaMigracion = /migracion-gastos/.test(err.message);
    if (!gastosFaltaMigracion) avisar(err.message, { tipo: "error" });
  }
  renderGastos();
  if (destinoActual === "insights") renderInsights();
}

function renderGastos() {
  if (!$("#gastos-lista")) return;
  const lista = gastosCache || [];
  if (gastosFaltaMigracion) {
    $("#gastos-resumen").innerHTML = "";
    $("#gastos-lista").innerHTML = estadoVacio({ icono: "a-alerta", titulo: "Falta un paso en la base", texto: "Corré supabase/migracion-gastos.sql en Supabase (SQL Editor) y recargá el panel." });
    return;
  }
  // Resumen del mes actual por categoría
  const mes = new Date().toISOString().slice(0, 7);
  const delMes = lista.filter((g) => String(g.fecha).startsWith(mes));
  const totalMes = delMes.reduce((t, g) => t + Number(g.monto), 0);
  const porCat = {};
  for (const g of delMes) porCat[g.categoria] = (porCat[g.categoria] || 0) + Number(g.monto);
  $("#gastos-resumen").innerHTML = lista.length ? `<div class="gastos-resumen__total">
      <small>Gastado este mes</small><strong>${formato.format(Math.round(totalMes))}</strong>
    </div>
    <div class="gastos-resumen__cats">${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) =>
      `<span class="gasto-chip">${escapar(nombreCategoriaGasto(c))} <b>${formato.format(Math.round(v))}</b></span>`).join("") || `<span class="gasto-chip">Sin gastos este mes</span>`}</div>` : "";
  if (!lista.length) {
    $("#gastos-lista").innerHTML = estadoVacio({ icono: "a-billete", titulo: "Todavía no anotaste gastos", texto: "Cargá la última compra de café o de insumos para empezar." });
    return;
  }
  // Agrupados por mes, del más nuevo al más viejo
  const meses = new Map();
  for (const g of lista) {
    const clave = String(g.fecha).slice(0, 7);
    if (!meses.has(clave)) meses.set(clave, []);
    meses.get(clave).push(g);
  }
  $("#gastos-lista").innerHTML = [...meses].map(([clave, gs]) => {
    const [a, m] = clave.split("-").map(Number);
    const titulo = new Date(a, m - 1, 1).toLocaleDateString("es-AR", { month: "long", year: "numeric" });
    const total = gs.reduce((t, g) => t + Number(g.monto), 0);
    return `<section class="gastos-mes">
        <h4 class="gastos-mes__titulo"><span>${escapar(titulo)}</span><b>${formato.format(Math.round(total))}</b></h4>
        ${gs.map((g) => `<div class="gasto${g.id === gastoEditando ? " gasto--editando" : ""}">
            <span class="gasto__fecha">${escapar(new Date(`${g.fecha}T12:00:00`).toLocaleDateString("es-AR", { day: "numeric", month: "short" }))}</span>
            <span class="gasto__texto"><strong>${escapar(g.concepto)}</strong><small>${escapar(nombreCategoriaGasto(g.categoria))}${g.notas ? ` · ${escapar(g.notas)}` : ""}</small></span>
            <b class="gasto__monto">${formato.format(Number(g.monto))}</b>
            <button type="button" class="icono-btn gasto__editar" data-gasto-editar="${escapar(g.id)}" aria-label="Editar gasto" title="Editar"><svg class="ico"><use href="#a-editar"/></svg></button>
            <button type="button" class="icono-btn gasto__borrar" data-gasto-borrar="${escapar(g.id)}" aria-label="Borrar gasto" title="Borrar"><svg class="ico"><use href="#a-tacho"/></svg></button>
          </div>`).join("")}
      </section>`;
  }).join("");
}

$("#gasto-categoria").innerHTML = CATEGORIAS_GASTO.map(([k, t]) => `<option value="${k}">${t}</option>`).join("");
const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
$("#gasto-fecha").value = hoyLocal();

// Editar: el mismo formulario de arriba se llena con el gasto y pasa a "Guardar cambios"
function editarGasto(g) {
  gastoEditando = g ? g.id : null;
  $("#gasto-titulo").textContent = g ? "Editar gasto" : "Nuevo gasto";
  $("#gasto-guardar").textContent = g ? "Guardar cambios" : "Agregar gasto";
  $("#gasto-cancelar").hidden = !g;
  $("#gasto-fecha").value = g ? String(g.fecha).slice(0, 10) : hoyLocal();
  $("#gasto-monto").value = g ? Number(g.monto) : "";
  const cat = $("#gasto-categoria");
  if (g && ![...cat.options].some((o) => o.value === g.categoria)) cat.insertAdjacentHTML("beforeend", `<option value="${escapar(g.categoria)}">${escapar(g.categoria)}</option>`);
  cat.value = g ? g.categoria : CATEGORIAS_GASTO[0][0];
  $("#gasto-concepto").value = g ? g.concepto : "";
  $("#gasto-notas").value = g ? g.notas || "" : "";
  renderGastos();
  if (g) {
    $("#gasto-form").scrollIntoView({ behavior: "smooth", block: "start" });
    $("#gasto-monto").focus({ preventScroll: true });
  }
}
$("#gasto-cancelar").addEventListener("click", () => editarGasto(null));

$("#gasto-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#gasto-guardar");
  cargando(boton, true);
  const datos = {
    fecha: $("#gasto-fecha").value,
    monto: $("#gasto-monto").value,
    categoria: $("#gasto-categoria").value,
    concepto: $("#gasto-concepto").value,
    notas: $("#gasto-notas").value,
  };
  try {
    const editando = gastoEditando;
    const { gasto } = await api("/api/admin-gastos", {
      method: editando ? "PATCH" : "POST",
      body: JSON.stringify(editando ? { id: editando, ...datos } : datos),
    });
    gastosCache = [gasto, ...(gastosCache || []).filter((x) => x.id !== gasto.id)]
      .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
    avisar(editando ? "Gasto actualizado" : `Gasto de ${formato.format(Number(gasto.monto))} anotado`);
    cargando(boton, false);
    editarGasto(null);
    $("#gasto-monto").focus();
  } catch (err) {
    avisar(err.message, { tipo: "error" });
  } finally {
    cargando(boton, false);
  }
});

$("#gastos-lista").addEventListener("click", async (e) => {
  const ed = e.target.closest("[data-gasto-editar]");
  if (ed) return editarGasto((gastosCache || []).find((x) => x.id === ed.dataset.gastoEditar));
  const b = e.target.closest("[data-gasto-borrar]");
  if (!b) return;
  const g = (gastosCache || []).find((x) => x.id === b.dataset.gastoBorrar);
  if (!g || !await confirmar(`¿Borrar el gasto «${g.concepto}» de ${formato.format(Number(g.monto))}?`)) return;
  try {
    await api(`/api/admin-gastos?id=${encodeURIComponent(g.id)}`, { method: "DELETE" });
    gastosCache = gastosCache.filter((x) => x.id !== g.id);
    if (gastoEditando === g.id) editarGasto(null); else renderGastos();
    avisar("Gasto borrado");
  } catch (err) {
    avisar(err.message, { tipo: "error" });
  }
});

// Insights → Caja del período: lo cobrado menos lo gastado, con el mismo
// filtro de rango. Los gastos se traen la primera vez que hace falta.
function gastosEnRango() {
  const desde = inicioDeRango(insightsRango);
  const desdeTexto = desde ? `${desde.getFullYear()}-${String(desde.getMonth() + 1).padStart(2, "0")}-${String(desde.getDate()).padStart(2, "0")}` : "";
  return (gastosCache || []).filter((g) => !desdeTexto || String(g.fecha) >= desdeTexto);
}

function renderCaja(i) {
  const caja = $("#stats-caja");
  if (!caja) return;
  if (gastosCache === null) {
    caja.innerHTML = `<h3 class="stats-panel__titulo">Caja del período</h3>${esqueleto(2, "baja")}`;
    cargarGastos();
    return;
  }
  if (gastosFaltaMigracion) {
    caja.innerHTML = `<h3 class="stats-panel__titulo">Caja del período</h3><p class="stats-panel__sub">Para ver lo cobrado menos lo gastado, corré supabase/migracion-gastos.sql en Supabase.</p>`;
    return;
  }
  const gastos = gastosEnRango();
  const gastado = gastos.reduce((t, g) => t + Number(g.monto), 0);
  const cobrado = i.facturacion;
  const resultado = cobrado - gastado;
  const porCat = {};
  for (const g of gastos) porCat[g.categoria] = (porCat[g.categoria] || 0) + Number(g.monto);
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(([, v]) => v));
  caja.innerHTML = `<div class="stats-panel__head"><div>
        <h3 class="stats-panel__titulo">Caja del período</h3>
        <p class="stats-panel__sub">Lo que cobraste menos lo que anotaste en Gastos. No es la contribución: esa ya descuenta el costo de lo vendido.</p>
      </div><button type="button" class="p-btn p-sec p-sm" data-ir-gastos>Anotar gasto</button></div>
    <div class="caja">
      <div class="caja__dato"><small>Cobrado</small><strong>${formato.format(Math.round(cobrado))}</strong></div>
      <span class="caja__signo" aria-hidden="true">−</span>
      <div class="caja__dato"><small>Gastado</small><strong>${formato.format(Math.round(gastado))}</strong></div>
      <span class="caja__signo" aria-hidden="true">=</span>
      <div class="caja__dato caja__dato--${resultado >= 0 ? "bien" : "mal"}"><small>Queda</small><strong>${formato.format(Math.round(resultado))}</strong></div>
    </div>
    ${cats.length ? `<div class="rank">${cats.map(([c, v]) => `<div class="rank__fila">
        <span class="rank__nombre">${escapar(nombreCategoriaGasto(c))}</span>
        <span class="rank__valor">${formato.format(Math.round(v))}</span>
        <div class="rank__track"><div class="rank__barra rank__barra--gasto" style="width:${(v / max) * 100}%"></div></div>
      </div>`).join("")}</div>` : `<p class="stats-panel__sub">No hay gastos anotados en este período.</p>`}`;
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-ir-gastos]")) irA("gastos"); });

// ===== Panel / login =====
function abrirPanel() {
  $("#login").hidden = true;
  $("#panel").hidden = false;
  document.querySelector(".admin").classList.add("admin--dentro");
  cargarPedidos();
  cargarStockInicio();
  if (pushSoportado() || esIOS) renderPush().then(() => renderInicio()).catch(() => {});
  // Cuántas reseñas nuevas y seguimientos de CRM hay, para mostrarlos en Inicio y badges
  api("/api/admin-resenas")
    .then((d) => { resenasCache = Array.isArray(d.resenas) ? d.resenas : []; marcarResenasNuevas(); })
    .catch(() => {});
  cargarClientes({ silencioso: true });
  empezarRevisionPedidos();
  // reiniciar el estado "cargado" de las tabs y abrir donde se estaba (o Inicio)
  Object.values(TABS).forEach((t) => (t.cargado = false));
  irA(location.hash.slice(1) || "inicio", { historial: false });
}

function cerrarSesion(aviso = "") {
  borrarToken();
  $("#login").hidden = false;
  $("#panel").hidden = true;
  $("#logout").hidden = true;
  document.querySelector(".admin").classList.remove("admin--dentro");
  $("#token").value = "";
  mensaje("#login-message", aviso ? `⚠️ ${aviso}` : "");
}

// "Mantener la sesión iniciada": recuerda la última elección; la primera vez
// viene tildado en el panel instalado en la pantalla de inicio.
const enPantallaDeInicio = navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
const recordarGuardado = leerAlmacen(localStorage, RECORDAR_KEY);
$("#recordar").checked = recordarGuardado ? recordarGuardado === "1" : enPantallaDeInicio;

$("#token-ver").addEventListener("click", () => {
  const input = $("#token");
  const ver = input.type === "password";
  input.type = ver ? "text" : "password";
  $("#token-ver").setAttribute("aria-pressed", String(ver));
  $("#token-ver").setAttribute("aria-label", ver ? "Ocultar la clave" : "Mostrar la clave");
  input.focus();
});

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = $("#login-entrar");
  guardarToken($("#token").value.trim(), $("#recordar").checked);
  cargando(boton, true);
  try {
    await api("/api/admin-pedidos");
    mensaje("#login-message", "");
    $("#token").type = "password";
    $("#token-ver").setAttribute("aria-pressed", "false");
    abrirPanel();
  } catch (err) {
    borrarToken();
    mensaje("#login-message", `⚠️ ${/autorizado/i.test(err.message) ? "Clave incorrecta" : err.message}`);
    $("#token").select();
  } finally {
    cargando(boton, false);
  }
});

$("#logout").addEventListener("click", () => cerrarSesion());
aplicarTema(temaActual());
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => aplicarTema(temaActual()));
if (token()) abrirPanel();
else $("#token").focus();

# AGENTS.md

Guía para agentes de IA que trabajan en **Merla Coffee**. El `README.md` cubre
puesta en marcha, deploy e integraciones (Mercado Pago, Brevo, Zipnova) en
detalle — no lo repitas acá. Este archivo es el modelo mental del código, las
convenciones y las trampas.

## Qué es

Tienda de café de especialidad en drip bags: carrito, packs, cupones ocultos,
puntos Club Merla, stock, retiro/envío y pago con Mercado Pago. **Sin build
step**: HTML/CSS/JS plano. Los datos viven en **Supabase**; el sitio y el backend
corren en **Cloudflare Workers**. Todo el texto de cara al código está **en
español** (nombres de variables, funciones, comentarios) — seguí esa convención.

## Arquitectura

```
Navegador ──> Cloudflare Worker (src/worker.js) ──> Supabase (PostgREST)
                                 ├──> Mercado Pago ──webhook──> descuenta stock + puntos
                                 ├──> Brevo (mails)
                                 └──> Zipnova (cotización de envío)
```

- **El navegador nunca toca Supabase directo.** Todo pasa por el Worker, vía
  `/api/<funcion>`.
- **Nunca se confía en montos del navegador.** Precios, descuentos, puntos y
  envío se **recalculan en el servidor** al cobrar. Ver "motor.js" abajo.
- **El stock se descuenta solo al confirmar el pago**: Mercado Pago por webhook;
  los de WhatsApp, al aprobarlos manualmente en `/admin`.

## Mapa de archivos

```
public/            Lo que ve el cliente (assets estáticos servidos por el Worker)
  index.html · app.js          tienda
  admin.html · admin.js · admin.css   panel privado (/admin)
  motor.js                     REGLAS compartidas front/back (precios, packs, puntos)
  styles.css · img/
src/
  worker.js        entrada de Cloudflare: rutea /api/* y sirve public/; handler `scheduled` (cron)
  adaptador.js     convierte Request de Cloudflare ⇄ el `event` estilo Netlify de los handlers
backend/           El servidor (nunca lo ve el navegador)
  functions/       un archivo por endpoint = /api/<nombre>
  lib/             clientes/helpers: supabase, mercadopago, brevo, admin, zipnova, envio-costo…
supabase/          SQL: schema.sql (todo desde cero) + migracion-*.sql
wrangler.toml      config de Cloudflare (assets, cron cada hora, vars)
```

### `motor.js` es especial

Vive en `public/` porque lo usan **los dos lados**: el navegador (para mostrar) y
el backend (para cobrar, vía `require("../../public/motor.js")`). Es la **única
fuente de verdad** de precios, packs, puntos y configuración (`CONFIG`). Si tocás
una regla de precio/punto, va acá y aplica en ambos lados a la vez.

## Cómo agregar un endpoint

1. Creá `backend/functions/mi-endpoint.js` que exporte `exports.handler = async (event) => {...}`.
   Devolvé `{ statusCode, headers, body }` (body es string JSON).
2. **Registralo en `src/worker.js`**: agregá el `import` y una entrada en el mapa
   `rutas`. Esto es fácil de olvidar y es lo que hace que `/api/mi-endpoint`
   exista. No hay descubrimiento automático de archivos.
3. Si es de administración, empezá con
   `if (!esAdmin(event)) return respuestaNoAutorizado();` (ver `backend/lib/admin.js`).
4. Para datos, usá los helpers `sb()` / `sbRpc()` de `backend/lib/supabase.js`
   (hablan con PostgREST). No hay ORM ni conexión SQL directa.

## Convenciones

- **Auth de admin**: header `X-Admin-Token` comparado con `ADMIN_TOKEN` por
  `timingSafeEqual`. El front lo guarda en `sessionStorage` (o en `localStorage`
  si se tilda "Mantener la sesión iniciada": `guardarToken`) y lo manda en cada
  `fetch` (ver `api()` en `admin.js`); un 401 con el panel abierto vuelve al
  login. No hay sesiones ni cookies.
- **Front sin framework**: vanilla JS con un helper `$ = (s) => document.querySelector(s)`,
  render por `innerHTML` con plantillas, y **siempre `escapar()` los datos del
  usuario** antes de meterlos en HTML.
- **Avisos y confirmaciones del panel**: `avisar(texto, { tipo, accion })` muestra
  un aviso flotante (con `accion: { texto: "Deshacer", fn }` para revertir) y
  `await confirmar("¿Pregunta?\n\nExplicación")` abre el diálogo propio (rojo si
  el verbo es Eliminar/Borrar/Rechazar…). **No uses `confirm()` ni `alert()`
  nativos.** `mensaje()` de los ids de `MENSAJES_FLOTANTES` manda los ✅/⚠️ como
  aviso; mientras carga una lista va `esqueletoSiVacio()` y, vacía, `estadoVacio()`.
- **Colores del panel**: todos son tokens de `:root` en `admin.css`, con versión
  oscura (sistema o `html[data-tema]`, botón "Tema" del menú). No metas hex
  sueltos: `--papel` (tarjeta), `--blanco` (campo), `--suave`, `--linea`,
  `--borde`, `--ok-*`, `--aviso-*`, `--error-*`, `--info-*`. `--verde` es
  relleno (lleva texto blanco encima); para verde como texto usá `--acento`.
- **Categorías de productos simples**: `cafe_bolsa`, `merch` o una propia con
  el nombre que elija el admin ("Packs y regalos", `limpiarCategoria` /
  `esCategoriaPropia` en `motor.js`). Las propias arman su pestaña y sección en
  la tienda (`renderCategoriasPropias`) y su bloque en el panel. Requiere
  `migracion-categorias-propias.sql`.
- **Productos nacen ocultos** (`activo = false`); se publican desde el panel.
  Dos tipos: `cafe` (precio por fórmula desde el costo del kilo) y `simple`
  (tazas, café en bolsa 1/4; precio a mano, stock en unidades directas).
- **Migraciones**: cambios de schema van como `supabase/migracion-*.sql` nuevos y
  también reflejados en `schema.sql` (que recrea todo desde cero). Se corren a
  mano en el SQL Editor de Supabase.
- **Número de pedido** (`#0001`): secuencia de Postgres `pedidos_numero_seq`, no un
  contador en el código. Se reinicia con `setval(...)` en el SQL Editor.

## Desarrollo y pruebas

- **Correr local**: `npx wrangler dev --port 8788` → http://localhost:8788.
  Secretos en `.dev.vars` (gitignoreado; copia de `.env`). **Ojo: apunta al
  Supabase real** — las mutaciones son reales; si probás algo destructivo (bajar
  stock, borrar), restaurá el estado después.
- **Admin de prueba**: entrá a `/admin` con el `ADMIN_TOKEN` de `.dev.vars`.
- **Tests**: `node --test` corre `test/*.test.js` (reglas de precio, cobro y
  envío), sin dependencias ni red. Si la máquina no tiene Node, se corren con el
  JavaScriptCore de macOS: ver `test/arnes-jsc.js`. Si tocás plata (motor,
  webhook, cron, cancelación), corrélos y sumá el caso nuevo.
- **No hay tests de UI.** Para verificar cambios de UI, conducí el navegador
  headless (Playwright/chromium) contra `wrangler dev`: login con el token,
  navegá la sección y chequeá `console --errors`. Las confirmaciones son un
  `<dialog class="confirmar">` propio: se aceptan tocando su botón (no `page.on("dialog")`).
- **Chequeo de sintaxis rápido**: `node --check <archivo>`.
- **Deploy**: cada push a `main` publica solo en Cloudflare (`keep_vars` conserva
  los secretos). El flujo del repo es commitear directo a `main`.

## Trampas conocidas

- **Navegación del panel** (`admin.js` → `DESTINOS`, `irA`): un menú plano
  (barra lateral en compu, barra de abajo + "Más" en celular) con el destino en
  el hash (`#pedidos`). Por dentro, Productos, Cupones, Reseñas y Ajustes siguen
  siendo pestañas de `#seccion-gestion` (`TABS`/`activarTab`); solo Ajustes
  muestra sus sub-pestañas (Precios, Envío, Mercado Pago, Avisos). Una vista
  nueva: agregala a `TABS` y a `DESTINOS` (o a `TABS_AJUSTES`). **Inicio**
  (`renderInicio`) arma "Para hacer" y los badges del menú con lo que ya trae
  el panel (pedidos, reseñas, stock).
- **Pedidos por etapa** (`etapaDe` en `admin.js`): Por cobrar (WhatsApp y
  manuales pendientes) → Por preparar (cobrados, `estado_entrega` pendiente o
  preparando) → En camino (despachado / listo_retiro) → Entregados. Los
  pendientes de Mercado Pago son carritos: solo aparecen en "Todos". Cada
  pedido es un renglón con su próximo paso; el detalle (`tarjetaPedido`) se abre
  en un panel y comparte los handlers (`manejarAccionPedido`). "Marcar enviado"
  (`abrirDespacho`) guarda código + estado en un solo PATCH y después manda el
  mail de despacho. El detalle trae `bloqueContacto` (datos que se copian de un
  toque y mensajes de WhatsApp según la etapa, `mensajesPedido`) y "Por
  preparar" tiene la hoja imprimible `abrirListaPreparar` (unidades reales con
  `unidadesDeItem`: un pack x5 son 5).
- **Pedidos nuevos sin recargar** (`revisarPedidosNuevos`, `admin.js`): con el
  panel a la vista, cada minuto vuelve a pedir `admin-pedidos` y avisa los que
  entraron (o los carritos que se cobraron), con "(N)" en el título de la
  pestaña. No repinta si hay un detalle o diálogo abierto (`panelOcupado`): la
  lista se pone al día al cerrarlo.
- **Buscador rápido** (`abrirBuscador`, "/" o Ctrl/⌘+K, "Buscar" del menú):
  busca en los pedidos ya cargados, clientes y productos, y por número o email
  también en la base. El diálogo usa la clase `rapido` (`.buscador` es el
  buscador de la lista de Pedidos: no reusar ese nombre).
- **Insights** (`admin.js`) calcula todo sobre los **últimos 200 pedidos** que
  trae `admin-pedidos`. Un rango de fechas más viejo que esa ventana queda
  incompleto. Si el volumen crece, mover el cálculo a una vista/endpoint de Supabase.
  El gráfico de tendencia va por día (últimos 14, con los días sin ventas),
  semana o mes, y "Más vendidos" agrupa por café (todas sus presentaciones).
- **Vista previa del producto** (`tarjetaVistaPrevia`, editor de Productos):
  arma la tarjeta como la ve la tienda con lo que se va escribiendo. Usa los
  tokens `--tienda-*` de `admin.css` (la tienda es siempre clara) y separa las
  notas con la misma regla que `separarNotas` (`backend/lib/supabase.js`): por
  ";" o, si no hay ninguno, por comas. Si cambiás una, cambiá la otra.
- **WhatsApp por transferencia**: el pedido de WhatsApp se guarda a precio de
  lista. Al "Marcar cobrado" el panel pregunta cómo pagó; con transferencia,
  `cambiosPorTransferencia` (`admin-pedidos.js`) baja el total con el 10% OFF
  (solo productos, no flete) y recalcula los puntos ANTES de aprobar. A uno ya
  cobrado se le aplica con "Pagó por transferencia" (`accion: "transferencia"`,
  descuenta los puntos de más). Cada pedido muestra costo y ganancia
  (`costoYGanancia`, misma cuenta que la contribución de Insights).
- **Ajustar monto cobrado** (botón del detalle, `accion: "ajustar"`,
  `cambiosPorAjuste` en `admin-pedidos.js`): el total pasa a ser lo cobrado de
  verdad, la diferencia acumulada queda en `pedidos.ajuste` (negativo =
  descuento) con `ajuste_motivo`, y los puntos se recalculan sin el flete (si ya
  estaba cobrado, se corrige el saldo del cliente). Migración
  `migracion-ajuste-monto.sql`. Los mails muestran la línea del ajuste.
- **Mails al cliente en cada paso**: Mercado Pago cobrado → confirmación
  (webhook). "Marcar cobrado" (WhatsApp/manual) → confirmación automática desde
  `admin-pedidos` (muestra el descuento por transferencia si hubo). "Marcar
  enviado" / "Listo para retirar" → `mailDespachoCliente` (casilla en el
  diálogo). "Entregado" → `mailEntregadoCliente`, una sola vez. `avisar: false`
  en el body los apaga. Si el mail falla, el cambio de estado igual se guarda.
- **Gastos** (`/admin → Gastos`, `/api/admin-gastos`, tabla `gastos`,
  migración `migracion-gastos.sql`): compras de materia prima, insumos, envíos…
  Insights muestra "Caja del período" = cobrado − gastado (`renderCaja`). No se
  mezcla con la contribución, que ya descuenta el costo de lo vendido: sumarlos
  contaría el café dos veces.
- **Pedidos cargados a mano** (`/admin → + Nuevo pedido`, canales en
  `ORIGENES_MANUALES`): el precio lo fija el admin, no el motor, y suman puntos
  solo si tienen email. Los descuentos son opcionales (`calcularDescuentosManual`). El cron no los borra ni les manda recordatorio aunque estén pendientes.
- **No existe tabla de "carritos"**: el carrito vive en `localStorage` del cliente
  hasta que confirma. Lo más parecido a un carrito abandonado son los pedidos
  `pendiente`, que un cron (cada hora, `wrangler.toml` → `[triggers]`) borra a las 48 h.
  A las 2 h (Mercado Pago) o 24 h (WhatsApp) les manda un mail con un link que
  rearma el carrito (`?retomar=`, lo lee `retomarPedidoDeURL` en `app.js`).
- **Un pendiente de Mercado Pago puede estar pago.** Si el aviso de MP no llegó,
  el pedido queda `pendiente` con la plata cobrada. Por eso el cron primero
  concilia contra la API de MP (`conciliarPagosMp`) y solo recuerda o borra los
  que MP confirmó sin pago. No agregues otro borrado de pendientes que se saltee eso.
- **Tres caminos acreditan un pago de MP** (webhook, `confirmar-pedido` y el
  cron) y los tres pasan por `backend/lib/cobro.js` → `acreditarPagoMp`. El
  webhook responde 500 a propósito cuando algo nuestro falla: así MP reintenta.
- **Cancelar ≠ eliminar.** `cancelar_pedido` (SQL, botón "Cancelar" del panel)
  revierte puntos, cupón y, si se pide, stock de un pedido cobrado y lo deja
  `cancelado`. `DELETE` solo borra la fila. Ninguno devuelve la plata.
- **Una sola dirección**: `www.` y `merla-coffee.merlacoffee.workers.dev` redirigen
  (301) a `merlacoffee.com.ar` (`backend/lib/dominio.js`, lo aplica `src/worker.js`).
  `/api/*` y los POST **nunca** se redirigen: MP guarda la URL del webhook al
  crear cada pago y un aviso redirigido llegaría sin cuerpo.
- **Los archivos de `public/` no pasan por el Worker**: Cloudflare los sirve
  directo. Solo las rutas de `run_worker_first` (`wrangler.toml` → `[assets]`)
  y las que no son un archivo ejecutan `src/worker.js`. Si agregás lógica que
  tiene que correr al abrir una página nueva, sumá esa ruta ahí.
- **Canjear puntos exige verificar el email**: código de 6 dígitos por mail →
  "pase" firmado en `localStorage` (`backend/lib/canje.js`, sin tablas: todo sale
  de un HMAC). Los tres checkouts rechazan `canjePuntos` sin `canjePase` válido.
  Si agregás otro lugar donde se gasten puntos, tiene que pedir el pase.
- **`/?producto=<id>` se reescribe en el Worker** (`backend/lib/pagina.js`): título,
  `og:`, precio y stock del producto en el HTML, para Google Merchant, Meta y las
  vistas previas de links. Si cambiás las etiquetas del `<head>` de `index.html`,
  revisá que los selectores de `paginaTienda` (`src/worker.js`) sigan encontrándolas.
- **Agotados en la tienda**: la grilla muestra solo productos con stock; los
  agotados van en la fila "Vuelven pronto" (`renderGrilla` en `app.js`) y los
  agotados marcados `descontinuado` no se muestran. Para que un café agotado
  desaparezca de la tienda, marcarlo descontinuado en el panel.
- **Reseñas**: tabla `resenas` (migraciones `migracion-resenas.sql` y
  `migracion-resenas-clientes.sql`). Llegan por dos caminos: el admin las carga
  a mano en `/admin → Reseñas`, o las deja el cliente desde el link que le manda
  el cron 5-14 días después de comprar (`pedirResenas`, `backend/lib/resenas.js`,
  endpoint `/api/resena`). Las de clientes entran `pendiente` + `verificada`, no
  se publican hasta que el admin las aprueba y no se editan. Son opiniones
  reales: no cargues texto de ejemplo en producción.
- **Perfil de sabor**: `productos.perfil_dulzor/acidez/cuerpo` (1 a 5, migración
  `migracion-perfil.sql`), se editan en el panel. La tienda los usa para las
  barritas y para "¿Cuál es para vos?" (`GUSTOS` en `app.js`); un café sin los
  tres valores no muestra perfil ni entra en la recomendación.
- **Foto de producto desde la etiqueta**: en el panel (Productos → Editar) se
  sube el PDF o PNG de la etiqueta y `public/etiqueta.js` la monta en el
  navegador sobre `img/maestra/bolsa-limpia.jpg` usando `calibracion.json`
  (posición, color, luz y reflejo). Si cambia la foto maestra, se regeneran
  los dos con `herramientas/calibrar-maestra.swift`. pdf.js se carga de cdnjs
  junto con su worker en la misma página (un Worker de otro dominio se cuelga).
- **Métricas de Insights** (`metricas_dia`, migración `migracion-metricas.sql`):
  contadores por día, sin datos de personas. `app.js` avisa una visita por
  sesión (`/api/visita`, con la fuente: Instagram, Google, mail…; los robots no
  cuentan) y el cron anota los carritos vencidos y cuántos de esos clientes
  igual compraron (`registrarCarritosVencidos`). Los lee `/api/admin-metricas`.
- **Íconos**: sprite SVG al principio de `index.html` (`<symbol id="i-...">`),
  se usan con `icono("nombre")` en `app.js`. Para uno nuevo, sumá el `<symbol>`.
- **Pasarelas de pago**: se prenden/apagan en `motor.js` → `CONFIG.pagos`. Hoy
  Mercado Pago activo, MODO implementado pero apagado.
- **APIs de envío**: se prenden/apagan desde `/admin → Ajustes → Envío` (claves
  `envio_zipnova` / `envio_andreani` / `envio_paqar` en `configuracion`, 1/0).
  Cotizan solo si tienen credenciales **y** están prendidas; el filtro se aplica
  en `envio-costo.js`, también al recobrar, así un carrito viejo no puede pagar
  por una API apagada. Es distinto del interruptor de **transportistas** (qué
  correo se muestra, tabla `transportistas`): uno elige a quién le preguntamos
  la tarifa, el otro cuál de las tarifas se ofrece.
- **Andreani con tarifa propia** (`backend/lib/envio-tabla.js`, proveedor
  `tabla`, interruptor `envio_tabla`): para despachar a mano sin API. Cobra de
  una tabla 4 zonas (por provincia; en Buenos Aires, CP 1000-1999 = AMBA) × 3
  cajas (las de `empaque.js`) × sucursal/domicilio, editable en `/admin → Ajustes → Envío`
  (claves `tarifa_<zona>_<caja>_<tipo>`). Arranca apagada. A sucursal no hay
  lista: el cliente la escribe (`sucursalLibre` → `sucursal.id = "a-eleccion"`).
- **Avisos por Telegram** (`backend/lib/telegram.js`): salen junto al mail al
  admin desde `avisos.js` (venta cobrada, pedido de WhatsApp, pago raro) y
  `resena.js`. El token es el Secret `TELEGRAM_BOT_TOKEN`; el chat se guarda en
  `configuracion.telegram_chat_id` con "Conectar" en `/admin → Ajustes → Avisos`
  (`getUpdates`: no le pongas webhook al bot o deja de funcionar). Nunca lanza.
- **Notificaciones del panel (Web Push)** (`backend/lib/push.js`, `public/sw-admin.js`,
  `public/admin.webmanifest`): cada dispositivo se suscribe en `/admin → Ajustes →
  Avisos` (tabla `push_suscripciones`); las claves VAPID se generan solas en
  `push_claves`. `enviarPush` cifra (RFC 8291, probado contra el vector del RFC)
  y firma (RFC 8292) con WebCrypto; salen junto al mail desde `avisos.js`,
  `resena.js` y `presupuesto.js`. En iPhone solo con el panel agregado a inicio.
- **Presupuestos** (`backend/lib/presupuestos.js`, `/admin → Presupuestos`): el
  cliente los ve en `/presupuesto/<token>` (lo arma el Worker, no es un archivo de
  `public/`) y puede aceptarlos (`/api/presupuesto`, avisa por push y Telegram).
  Los totales se recalculan en el servidor. Las líneas con `presentacion` se
  pueden cargar como pedido manual; las libres (el armado con café del cliente,
  de la calculadora) no, porque no tienen stock. Migración:
  `migracion-push-presupuestos.sql`.
- **CRM / Clientes** (`backend/lib/crm.js`, `/api/admin-clientes`, `/admin → Clientes`):
  unifica minoristas y mayoristas cruzando `clientes`, `pedidos` y `presupuestos`
  por email o teléfono normalizado, calcula LTV/favoritos y 5 segmentos
  (`seguimiento`, `recompra`, `b2b`, `puntos`, `vip`). `clientes.email` ahora es
  opcional para cargar leads sin mail (sin romper Club Merla); las notas viven en
  `cliente_interacciones`. Migración: `migracion-crm.sql`.
- **Ventas para finanzas** (`backend/lib/ventas.js`, `/api/ventas`): solo
  lectura de los pedidos aprobados desde `?desde=`, con `comision` (de
  `comisionMpDe`), `envio` (`envio_costo_real ?? envio_costo`, 0 con retiro) y
  `costo` de lo vendido (`costoDePedido`: `costo_linea` de cada item o, si un
  pedido viejo no lo tiene, `costoDeLinea` con el catálogo de hoy; misma cuenta
  que `contribucionPedido` del panel; `costoCompleto: false` si falta alguno).
  Auth propia: `Authorization: Bearer <VENTAS_TOKEN>` por `timingSafeEqual`,
  nunca `X-Admin-Token` (a una app externa no se le da la clave de admin); sin
  el secreto responde 503. Pagina de a 1000. Tests: `test/ventas.test.js`.
- **Widget del iPhone** (`/api/widget-resumen`, `backend/lib/widget.js`): es
  PÚBLICO a propósito (un widget no puede guardar la clave de admin). Lleva solo
  cantidades por etapa, números de pedido, ventas por día y stock bajo; **nunca
  datos de clientes** (el test lo controla). Si sumás un campo, que siga así.
- **Tarjeta Club Merla en Google Wallet** (`backend/lib/wallet-google.js`,
  `/api/wallet`, botón en la sección Club Merla de la tienda): pide el mismo
  pase del código por mail que el canje. El link firma un JWT RS256 (WebCrypto)
  con la cuenta de servicio; el id de la tarjeta es un HMAC del email (Google no
  ve el email en los ids). Cada cambio de puntos (`acreditarPagoMp` y los POST
  de `admin-pedidos`) llama `sincronizarWalletDePedido`, que nunca lanza.
  Secrets: `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SA_EMAIL`,
  `GOOGLE_WALLET_SA_KEY`; sin ellos el botón no aparece. Si sumás otro lugar
  que mueva puntos, sincronizá la tarjeta ahí también.
- **Sin credenciales de un servicio no se rompe nada**: mails (Brevo) y envío a
  domicilio (Zipnova) se degradan con aviso; el resto sigue funcionando.

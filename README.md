# Merla Coffee — Sitio web

Tienda de café de especialidad en drip bags: carrito, packs, cupones ocultos, puntos Club Merla, **stock automático**, retiro/envío y pago online con **Mercado Pago**. Los datos viven en **Supabase**; el sitio y el backend corren en **Cloudflare Workers**.

## Arquitectura

```
Navegador ──> Cloudflare Worker ──> Supabase (productos, stock, cupones, clientes, pedidos)
              (src/worker.js)   │
                                ├──> API de Mercado Pago ──webhook──> descuenta stock + puntos
                                └──> Brevo (mails de aviso y confirmación)
```

- El navegador **nunca** toca Supabase directo: todo pasa por el Worker.
- Los precios/descuentos se calculan con `motor.js` tanto en la web (para mostrar) como en el servidor (para cobrar): no se puede pagar un monto adulterado.
- El stock se descuenta **solo cuando se confirma el pago**: Mercado Pago lo hace por webhook; los de WhatsApp, al aprobarlos en `/admin`.

## Archivos

```
public/            La web que ve el cliente
  index.html         tienda · admin.html  panel privado
  app.js             lógica de la tienda · admin.js  lógica del panel
  motor.js           REGLAS compartidas (precios, costos, packs, puntos)
  styles.css · admin.css · img/

src/
  worker.js          entrada de Cloudflare: rutea /api/* y sirve public/
  adaptador.js       convierte Request de Cloudflare ⇄ el `event` de los handlers

backend/           El servidor (nunca lo ve el navegador)
  functions/         un archivo por endpoint (= /api/<nombre>)
  lib/               clientes: supabase, mercadopago, brevo, modo, admin…

supabase/          SQL: schema.sql (todo desde cero) + migraciones
wrangler.toml      configuración de Cloudflare (assets, cron, vars)
```

`motor.js` vive en `public/` porque lo usan **los dos lados**: el navegador (para mostrar) y el backend (para cobrar). Es la única fuente de verdad de los precios.

## Puesta en marcha (una sola vez)

1. **Crear las tablas**: en [Supabase](https://supabase.com) → tu proyecto → **SQL Editor** → pegá todo el contenido de `supabase/schema.sql` → **Run**. Eso crea las tablas con los 7 cafés, las presentaciones y 2 cupones de ejemplo.
2. **Claves locales**: copiá `.env.example` a `.env` y completá `SUPABASE_URL` (la **Project URL**, no la URL del Dashboard), `SUPABASE_SECRET_KEY` (la clave `sb_secret_...`) y `ADMIN_TOKEN` (una clave larga para administrar pedidos). Están en Supabase → **Connect** o **Settings → API Keys**. Si tu proyecto todavía usa claves legacy, podés usar `SUPABASE_SERVICE_ROLE_KEY`. El `.env` está gitignoreado: nunca se sube. Para probar con Cloudflare local también: `cp .env .dev.vars`.
3. **Probar local**: `npx wrangler dev --port 8788` y abrir http://localhost:8788

## Publicar en Cloudflare (hosting principal)

1. Entrá a [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → **Import a repository** y elegí `merla-coffee`.
2. Build command: `echo listo` (no hay build). Deploy command: `npx wrangler deploy` (el default). Toda la configuración real está en `wrangler.toml`.
3. En el proyecto → **Settings → Variables and Secrets** cargá como **Secret**: `SUPABASE_SECRET_KEY`, `ADMIN_TOKEN`, `MP_ACCESS_TOKEN` y `BREVO_API_KEY` (y `VENTAS_TOKEN` si conectás una app de finanzas: ver [Ventas para una app de finanzas](#ventas-para-una-app-de-finanzas)). Después **Retry deployment**.
4. Cada push a `main` publica solo. La URL queda tipo `https://merla-coffee.<tu-cuenta>.workers.dev` (el webhook de Mercado Pago la detecta automáticamente).

La web llama al backend por `/api/<funcion>` y `src/worker.js` lo rutea al archivo correspondiente de `backend/functions/`.

## Administración diaria (desde `/admin`)

Entrá a `https://<tu-sitio>/admin` con tu `ADMIN_TOKEN`. Todo se hace desde ahí:

- **Pedidos**: todos los canales, con número (#0001), filtros (Todos / Mercado Pago / WhatsApp), 🗑 para borrar y ✉️ para (re)enviar la confirmación. Los de WhatsApp se aprueban con **Marcar cobrado** (descuenta stock y suma puntos); **Rechazar** no toca el stock.
- **Stock**: cargás los gramos de café en grano y calcula las drip bags (12 g c/u). "Sumar" agrega; "Fijar" reemplaza.
- **Precios**: cargás el costo de la bolsa de 250 g y calcula la unidad y el pack. El precio se puede redondear a mano (botón ≈) y muestra el margen real.
- **Cupones**: crear/editar y activar/desactivar. **No se muestran en la web**: pasalos por Instagram/WhatsApp. Se usan una vez por email.
- **Productos**: alta con foto (se sube a Supabase Storage). Nacen **ocultos**: se publican con un botón cuando hay stock. Dos tipos: **☕ Café** (precio por fórmula desde el costo del kilo, como siempre) o **🏷️ Producto simple** (tazas, cafés en bolsa de 1/4 kilo, etc.): se carga el precio de venta a mano, sin costo ni margen, y el stock es en unidades directas (sin conversión a drip bags).

Los carritos abandonados (pendientes > 48 h) los borra solo un cron que corre cada hora (`wrangler.toml` → `[triggers]`). Antes de borrarlos, el mismo cron verifica contra Mercado Pago que de verdad no se hayan pagado y les manda un mail con un link para retomar el pedido.

## Club Merla

1 punto por cada $100 al confirmar un pago (Mercado Pago o WhatsApp; el cliente deja su email al comprar, sin registro). Con 350 puntos canjea $1.500 desde el carrito. La config está en `motor.js` (`CONFIG.fidelidad`).

## Reglas de precios (en `motor.js`)

- 5% OFF llevando 5+ unidades sueltas (los packs no cuentan: ya tienen su descuento).
- El pack x5 sale del precio unitario con 10% OFF (`CONFIG.pack`); el precio unitario sale del costo de los 250 g con 40% de margen (`CONFIG.costos`), y se puede fijar a mano desde el panel.
- Canje de puntos: requiere pedido de al menos 2× el descuento.

## Pago online (Mercado Pago / MODO)

Las pasarelas se prenden y apagan en `public/motor.js` → `CONFIG.pagos`. Hoy: **Mercado Pago activo, MODO apagado** (implementado y listo para reactivar).

### Mercado Pago (Checkout Pro) — pasarela activa

El botón "Pagar con Mercado Pago" redirige al checkout de MP; al aprobarse el pago (webhook `mercadopago-webhook` + respaldo `confirmar-pedido`) se descuenta stock y se acreditan puntos. Solo necesita **una** variable: `MP_ACCESS_TOKEN`.

1. Entrá al [panel de desarrolladores de MP](https://www.mercadopago.com.ar/developers/panel) → **Crear aplicación** (tipo: pagos online, Checkout Pro).
2. En **Credenciales de prueba**: copiá el **Access Token** (`TEST-...`) para sandbox — no cobra de verdad y el carrito lo avisa.
3. Cargalo como `MP_ACCESS_TOKEN` en `.env`/`.dev.vars` (local) y como **Secret** en Cloudflare → Settings → Variables and Secrets.
4. Para cobrar en serio: repetir con el Access Token **productivo** (`APP_USR-...`). Nada más — el ambiente se detecta solo por el prefijo del token.

Tarjetas de prueba y docs: https://www.mercadopago.com.ar/developers/es/docs/checkout-pro/additional-content/your-integrations/test/cards

### MODO — apagado, para reactivar algún día

1. Alta en un gateway (recomendado: Decidir Plus de [Payway](https://www.payway.com.ar)).
2. Pedir credenciales productivas en [modo.com.ar/comercios/tiendas-online](https://www.modo.com.ar/comercios/tiendas-online) (~48 hs hábiles).
3. Variables: `MODO_ENV=produccion`, `MODO_USERNAME`, `MODO_PASSWORD`, `MODO_PROCESSOR_CODE`, `MODO_CC_CODE=1CSI`.
4. En `motor.js`: `CONFIG.pagos.modo = true`. En `app.js`: `MODO_AMBIENTE = "produccion"`. Volver a publicar.

Docs: https://merchants.modo.com.ar/docs

## Mails (Brevo)

Avisos automáticos y confirmaciones al cliente. Se usa **Brevo** (plan gratis: 300 mails/día).

**Remitente**: los mails salen desde `hola@merlacoffee.com.ar` cuando `MAIL_REMITENTE_DOMINIO` (en `wrangler.toml`) tiene esa dirección; si está vacío, desde `MAIL_REMITENTE` (la casilla de Gmail). Mandar desde el dominio propio evita que Gmail y Outlook los marquen como spam, pero exige el dominio **autenticado en Brevo** (Senders, Domains → Domains: registros `brevo-code`, DKIM y DMARC en el DNS de Cloudflare, con los CNAME en "DNS only") y `hola@` agregado como remitente. Si Brevo rechaza el remitente del dominio, el mail se reintenta solo con el de Gmail. Las respuestas de los clientes van siempre a `MAIL_ADMIN` (`replyTo`).

- **Automático**: al cobrarse una venta por Mercado Pago salen dos mails: el aviso a `MAIL_ADMIN` y la confirmación al cliente. Un pedido nuevo de WhatsApp solo avisa al admin (todavía no se cobró).
- **Manual**: en `/admin`, el botón ✉️ de cada pedido (re)envía la confirmación al cliente.

Configuración (una sola vez):

1. En [brevo.com](https://www.brevo.com) → **Settings → Senders** → agregar `merlacoffee@gmail.com` y verificarlo con el link que llega por mail.
2. **Settings → SMTP & API → API Keys** → generar una key.
3. Cargar en `.env`/`.dev.vars` (local) y como **Secret** en Cloudflare: `BREVO_API_KEY`. Opcionales: `MAIL_REMITENTE` y `MAIL_ADMIN` (por defecto `merlacoffee@gmail.com`).

Sin `BREVO_API_KEY` no se rompe nada: los mails simplemente no se envían y queda el aviso en los logs.

## Avisos al celular (Telegram)

Cada venta cobrada, cada pedido nuevo de WhatsApp, los pagos raros y las reseñas para aprobar llegan también como mensaje de un bot de Telegram (además del mail a `MAIL_ADMIN`). Se configura una vez:

1. En Telegram, **@BotFather** → `/newbot` → copiar el token.
2. Cloudflare → Workers & Pages → merla-coffee → Settings → Variables and Secrets → **Secret** `TELEGRAM_BOT_TOKEN`.
3. Escribirle «hola» al bot (o sumarlo a un grupo y escribir ahí, para que les llegue a varios).
4. `/admin` → Ajustes → **Avisos** → **Conectar**: toma el último chat que le escribió al bot, lo guarda en `configuracion` (`telegram_chat_id`) y manda un mensaje de prueba.

`TELEGRAM_CHAT_ID`, si existe, manda sobre el chat guardado. Sin token o sin chat no se envía nada y el resto sigue igual (`backend/lib/telegram.js`).

## Notificaciones del panel en el celular

Además del mail y de Telegram, el panel instalado manda notificaciones como una app (ventas, pedidos de WhatsApp, pagos raros, reseñas y presupuestos aceptados), sin servicios de terceros:

1. Correr `supabase/migracion-push-presupuestos.sql` en el SQL Editor.
2. En el celular, abrir `merlacoffee.com.ar/admin` y agregarlo a la pantalla de inicio (en iPhone, desde Safari: Compartir → Agregar a inicio; si ya estaba, borrarlo y volver a agregarlo).
3. Abrir el panel desde ese ícono → Ajustes → Avisos → **Activar en este dispositivo**.

Las claves VAPID se generan solas y quedan en `push_claves`; no hay secretos que cargar.

## Presupuestos

`/admin → Presupuestos`: líneas de productos de la tienda o libres, descuento, validez y notas. **Calcular armado** arma el precio del armado de drip bags con el café del cliente (insumos tildados + merma + mano de obra + indirectos, y el margen). El cliente recibe un link `/presupuesto/<token>` (por WhatsApp o copiado), lo guarda en PDF desde el navegador y lo puede aceptar; un aceptado con productos de la tienda se carga como pedido con un toque.

## Catálogo en Google y Meta

Lo que la web ya trae para vincularla con **Google Merchant Center** y **Meta (Facebook/Instagram) Commerce**:

- **Feed de productos**: `https://merlacoffee.com.ar/api/feed` (RSS con el namespace `g:`; sirve para los dos). Se carga como "feed programado" / "lista de datos" en cada panel. No incluye productos sin foto. Las fotos sembradas van en su copia JPG (`public/img/<nombre>_web.jpg`), porque Meta no toma WebP de forma confiable: las fotos nuevas conviene subirlas en JPG o PNG.
- **Ficha por producto**: `/?producto=<id>` sale con el título, la foto, el precio y el stock de ese producto en el HTML (etiquetas `og:`/`product:` y JSON-LD). Es lo que Google y Meta comparan contra el feed, y lo que usa WhatsApp para la vista previa del link. Lo arma `backend/lib/pagina.js` + `HTMLRewriter` en `src/worker.js`.
- **Verificación del dominio**: pegar en `wrangler.toml` el código de la opción "etiqueta HTML" (solo el valor de `content`): `GOOGLE_SITE_VERIFICATION` y `META_DOMAIN_VERIFICATION`. Alternativa sin tocar código: el registro TXT que ofrecen ambos paneles, cargado en el DNS de Cloudflare.
- **Políticas y contacto**: `/politicas` (envíos, pagos, cambios y devoluciones, botón de arrepentimiento, privacidad). Google Merchant la exige. Si cambia cómo se vende, actualizarla.
- **Eventos**: el Pixel de Meta y GA4 ya mandan `ViewContent`, `AddToCart`, `InitiateCheckout` y `Purchase` con el id de producto del feed, solo si el visitante aceptó las cookies.

## Ventas para una app de finanzas

`GET /api/ventas?desde=AAAA-MM-DD` devuelve los pedidos **aprobados** desde esa fecha (sin `desde`, el último mes) para que una app de finanzas, como Fino, los anote sola como ingresos del negocio, con lo que costó venderlos:

```json
{ "moneda": "ARS", "desde": "2026-12-01", "completo": true,
  "ventas": [{ "id": "…", "numero": 42, "fecha": "2026-12-01T15:00:00Z", "total": 25000,
               "canal": "Mercado Pago", "comision": 2000, "envio": 3500,
               "costo": 7500, "costoCompleto": true, "detalle": "2× Café…" }] }
```

- `comision`: lo que se lleva Mercado Pago, con los % de **Costos** (0 si no se cobró por MP).
- `envio`: lo que salió el envío (el costo real si está cargado, si no lo que se cobró; 0 si retiró).
- `costo`: lo que costó lo vendido (café, insumos, mercadería), la misma cuenta que el costo de cada pedido en el panel, sin la comisión. `costoCompleto` es `false` si algún producto no tiene costo cargado.
- Es **solo lectura** y pide su propia clave, no la de administración: `Authorization: Bearer <VENTAS_TOKEN>`. Cargá `VENTAS_TOKEN` como **Secret** en Cloudflare con la clave que genera la app (sin el secreto, la dirección responde 503). Para cortarle el acceso, cambiala o borrala.

## Envío (Zipnova y/o Andreani)

El envío se cotiza **en vivo** según el peso estimado de lo que se compra, y ese costo se suma al total que se cobra (Mercado Pago o WhatsApp): nunca se confía en un monto mandado por el navegador, se vuelve a calcular en el servidor al pagar.

Hay **tres proveedores de tarifas** y se pueden usar juntos:

| | Qué es | Credenciales |
|---|---|---|
| **Zipnova** | Agregador: una integración, muchos transportistas (OCA, Correo Argentino, Andesmar, Chazki…) | Autoservicio |
| **Andreani** | Directo al transportista, sin el margen del agregador | Las da su equipo comercial con el contrato |
| **paq.ar** (MiCorreo) | Correo Argentino directo. En la prueba que hicimos salió **la mitad** que la opción más barata del agregador | Se piden por el formulario de contacto de Correo Argentino |

Si están los dos configurados, se cotizan **en paralelo** y las opciones se mezclan en una sola lista ordenada por precio — al cliente le da igual de dónde sale la tarifa. Si uno falla o está caído, el otro igual responde. Qué transportistas se muestran se elige en `/admin` → Ajustes → Envío, y ese interruptor aplica a los dos proveedores por igual.

- **Prender y apagar cada API**: en `/admin` → Ajustes → Envío hay un interruptor por proveedor. Apagar uno **no borra sus credenciales**: simplemente se le deja de pedir tarifas, y las opciones que ya había dado dejan de poder cobrarse. Sirve para probar un proveedor nuevo, o para sacar uno que está caro o caído sin tocar código ni desplegar. Con todos apagados queda solo el retiro. Requiere correr `supabase/migracion-proveedores-envio.sql`; sin eso los tres se asumen prendidos, como venía funcionando.
- **Peso estimado**: cada tipo de producto (drip bag, café en bolsa de 1/4, tazas/otros) tiene un peso configurable en `/admin` → Ajustes → Envío. Se usa `peso × unidades del carrito` para cotizar.
- **Retiro** no cotiza nada: el envío solo entra en juego cuando el cliente elige "Envío a domicilio" y carga su código postal.
- **Sin credenciales** no se rompe nada: el envío a domicilio queda deshabilitado con un aviso claro (retiro y WhatsApp sin envío siguen funcionando).

### Andreani con tarifa propia (despacho a mano)

Sin contrato con Andreani: el cliente paga según una tabla y el paquete se despacha a mano en Andreani. Se prende en `/admin → Ajustes → Envío → Andreani (tarifa propia)` y los precios se editan ahí mismo: 4 zonas (CABA y GBA / Centro / Cuyo-NOA-NEA-norte patagónico / Salta, Jujuy y sur patagónico) × caja chica, mediana y grande × sucursal o domicilio. Los valores iniciales salen del cotizador de andreani.com desde La Plata (noviembre 2026); actualizarlos cuando Andreani aumente. A sucursal, el cliente escribe en cuál lo retira. Después se carga el código de seguimiento en el pedido y al cliente le llega el mail con el link de Andreani.

### Configurar Zipnova

1. Creá una cuenta en [Zipnova](https://www.zipnova.com/ar/productos/envios) y pedí tus credenciales de integración por **API con autenticación Basic** (token + secret de una cuenta propia; no hace falta el flujo OAuth, que es para apps multi-cuenta).
2. Cargá `ZIPNOVA_TOKEN`, `ZIPNOVA_SECRET` y `ZIPNOVA_ACCOUNT_ID` en `.env`/`.dev.vars` (local) y como **Secrets** en Cloudflare → Settings → Variables and Secrets.

Docs de la API: https://docs.zipnova.com/envios/recursos-api/envios/cotizar-envios

### Configurar Andreani

1. Registrá la cuenta de negocio en [Andreani](https://www.andreani.com/) y pedile a tu ejecutivo comercial las **credenciales de API** y los **números de contrato**. Ojo: Andreani asigna un contrato distinto por modalidad (uno para entrega a domicilio y otro para entrega en sucursal); podés tener uno solo.
2. Cargá en `.env`/`.dev.vars` y como Secrets en Cloudflare:
   - `ANDREANI_USUARIO`, `ANDREANI_PASSWORD` — para el login que devuelve el token
   - `ANDREANI_CLIENTE` — tu número de cliente
   - `ANDREANI_SUCURSAL_ORIGEN` — desde dónde se despacha
   - `ANDREANI_CONTRATO_DOMICILIO` y/o `ANDREANI_CONTRATO_SUCURSAL`
   - `ANDREANI_AMBIENTE=qa` mientras probás (apunta a `apisqa.andreani.com`); vacío = producción
3. **Probá primero en QA**: pedí un envío de prueba desde el carrito con un CP real y mirá en los logs de `wrangler dev` que la cotización vuelva con precio. Recién ahí sacá `ANDREANI_AMBIENTE`.

Endpoints que usa la integración (`backend/lib/andreani.js`): `GET /login` (Basic → token en el header `x-authorization-token`), `GET /v1/tarifas` (cotización) y `GET /v2/sucursales` (puntos de retiro).

### Configurar paq.ar (MiCorreo)

Es Correo Argentino directo, sin el margen del agregador. Referencia de lo que se puede ahorrar: La Plata → Córdoba, 4 kg, valor declarado $15.000 cotizó **$7.025** (Clásico) contra **$14.091** de la opción más barata que daba Zipnova para el mismo envío.

1. Pedí las credenciales por el **formulario de contacto** de [Correo Argentino](https://www.correoargentino.com.ar/MiCorreo/public/primeros-pasos). Ojo: las de TEST y las de PRODUCCIÓN son distintas, pedí las dos.
2. Cargá `PAQAR_USER_TOKEN`, `PAQAR_PASSWORD_TOKEN`, `PAQAR_CUSTOMER_ID` y `PAQAR_CP_ORIGEN` (1900 = La Plata).
3. Probá con `PAQAR_AMBIENTE=test` antes de sacarlo a producción.

Endpoints que usa la integración (`backend/lib/paqar.js`): `POST /token` (Basic → JWT), `POST /rates` (cotización; sin `deliveredType` devuelve domicilio y sucursal juntos) y `GET /agencies?provinceCode=` (sucursales, por código de provincia — la traducción desde el nombre está en `CODIGOS_PROVINCIA`).

Las tarifas de paq.ar vienen por servicio (Clásico, Expreso, Hoy), así que el carrito muestra el nombre del servicio y el plazo debajo del transportista: si no, serían dos filas iguales de "Correo Argentino" con distinto precio.

En `/admin` → Ajustes → Envío el aviso de arriba dice con qué proveedores está cotizando y cuáles quedan sin conectar.

## Notas

- El número de WhatsApp está en `WHATSAPP` al inicio de `app.js`.

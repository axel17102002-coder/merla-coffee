// ===== Motor de precios de Merla Coffee =====
// Reglas de negocio puras, compartidas entre el navegador (app.js, admin.js) y
// el backend. Los DATOS (productos, stock, precios, cupones) viven en Supabase;
// este motor solo calcula.
//
// OJO: este archivo se descarga al navegador. Acá van FÓRMULAS, nunca números
// sensibles (costos, márgenes): esos viajan en `cfg` desde la base y solo los
// recibe el panel de administración.

const CONFIG = {
  // Pasarelas de pago habilitadas. MODO queda implementado pero apagado:
  // para reactivarlo poné `modo: true` (y cargá las credenciales productivas).
  pagos: {
    mercadopago: true,
    modo: false,
  },
  descuentoCantidad: 5, // unidades sueltas mínimas para el descuento
  descuentoPorcentaje: 5, // % de descuento sobre las unidades sueltas
  transferencia: {
    descuento: 10, // % OFF pagando por transferencia o depósito (se coordina por WhatsApp)
    redondeo: 10,  // múltiplo al que se redondea (10: $1.781 → $1.780; 50: → $1.800; 1 = sin redondeo)
  },
  drip: {
    gramosPorUnidad: 12, // gramos de café por drip bag (confirmado con el packaging)
  },
  pack: {
    unidades: 5, // drip bags que trae el pack
    descuento: 10, // % OFF del pack respecto de comprar las unidades sueltas
  },
  // OJO: los costos y el margen NO van acá. Este archivo se descarga al
  // navegador: cualquiera vería la estructura de costos. Viven en la base
  // (tablas `insumos` y `configuracion`) y los lee solo el panel de admin.
  fidelidad: {
    puntosPorCien: 1, // 1 punto por cada $100 pagando con MODO
    canjePuntos: 350, // puntos necesarios para canjear
    canjeDescuento: 1500, // $ de descuento al canjear
  },
};

// Precio pagando por transferencia/depósito, redondeado al múltiplo elegido
// (por defecto de a $10, configurable en /admin → Precios → Configuración).
function precioTransferencia(monto, multiplo = CONFIG.transferencia.redondeo) {
  const bruto = (Number(monto) * (100 - CONFIG.transferencia.descuento)) / 100;
  const m = Number(multiplo);
  return Number.isFinite(m) && m > 1 ? redondearPrecio(bruto, m) : Math.round(bruto);
}

// Número de pedido legible: 7 → "#0007"
function numeroPedido(n) {
  return "#" + String(n || 0).padStart(4, "0");
}

// ===== Comisión de Mercado Pago por método de pago =====
// MP cobra distinto según con qué pagó el cliente. La clave se guarda en
// `pedidos.mp_metodo` (la completa el webhook, o a mano desde /admin) y el % de
// cada método vive en `configuracion` (sensible: nunca acá).
// Canales de los pedidos cargados a mano desde /admin. Se cobran por fuera de la
// web, así que no son carritos abandonados: el cron no los toca.
const ORIGENES_MANUALES = ["mayorista", "directa"];

// Categorías de los productos simples: dos fijas ("cafe_bolsa" = café en bolsa,
// "merch" = tazas y otros) y las que crea el admin con el nombre que quiera
// ("Packs y regalos"). Las propias tienen su pestaña en la tienda.
const CATEGORIAS_FIJAS = ["cafe_bolsa", "merch"];
function limpiarCategoria(categoria) {
  const t = String(categoria || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return t || "merch";
}
const esCategoriaPropia = (categoria) => Boolean(categoria) && !CATEGORIAS_FIJAS.includes(categoria);

const METODOS_PAGO_MANUAL = [
  { clave: "transferencia", etiqueta: "Transferencia o depósito" },
  { clave: "efectivo", etiqueta: "Efectivo" },
  { clave: "mercadopago", etiqueta: "Mercado Pago" },
  { clave: "otro", etiqueta: "Otro" },
];

// Ciclo de vida logístico de un pedido ya cobrado (independiente del estado
// de pago). Lo usan /admin para despachar y el cron para pedir reseñas recién
// después de despachado.
const ESTADOS_ENTREGA = [
  { clave: "pendiente", etiqueta: "Por preparar" },
  { clave: "preparando", etiqueta: "Preparando" },
  { clave: "listo_retiro", etiqueta: "Listo para retirar" },
  { clave: "despachado", etiqueta: "Despachado" },
  { clave: "entregado", etiqueta: "Entregado" },
];

// Arma el link oficial de seguimiento según el transportista cuando el admin
// carga solo el código. Si el código ya es una URL, la respeta tal cual.
function urlTracking(transportista, codigo) {
  const c = String(codigo || "").trim();
  if (!c) return "";
  if (/^https?:\/\//i.test(c)) return c;
  const t = String(transportista || "").toLowerCase();
  const q = encodeURIComponent(c);
  if (t.includes("correo argentino") || t.includes("paq")) {
    return `https://www.correoargentino.com.ar/formularios/e-commerce?id=${q}`;
  }
  if (t.includes("andreani")) {
    return `https://www.andreani.com/envio/${q}`;
  }
  if (t.includes("oca")) {
    return `https://www.oca.com.ar/Busquedas/Envios?numero=${q}`;
  }
  return "";
}

const METODOS_MP = [
  { clave: "dinero", etiqueta: "Dinero en Mercado Pago", config: "comision_mp_dinero" },
  { clave: "debito", etiqueta: "Débito", config: "comision_mp_debito" },
  { clave: "credito", etiqueta: "Crédito", config: "comision_mp_credito" },
  { clave: "prepaga", etiqueta: "Prepaga", config: "comision_mp_prepaga" },
  { clave: "cuotas_sin_tarjeta", etiqueta: "Cuotas sin tarjeta", config: "comision_mp_cuotas_sin_tarjeta" },
  { clave: "otros", etiqueta: "Otro medio", config: null },
];

// % de comisión de un método. Si el método no tiene su % cargado (o es 0), cae
// al promedio general (`comisionMp`). Así los pedidos viejos, los de método
// desconocido y los métodos sin configurar siguen usando el promedio.
function comisionMpPorcentaje(metodo, cfg) {
  const porMetodo = (cfg && cfg.comisionMpMetodos) || {};
  const propio = metodo ? Number(porMetodo[metodo]) : NaN;
  if (Number.isFinite(propio) && propio > 0) return propio;
  const promedio = Number(cfg && cfg.comisionMp);
  return Number.isFinite(promedio) && promedio > 0 ? promedio : 0;
}

// Comisión en $ de un pedido. Solo los cobrados por Mercado Pago pagan
// comisión, y se calcula sobre el total (MP cobra sobre lo cobrado, envío
// incluido). Los de WhatsApp devuelven 0.
function comisionMpDe(pedido, cfg) {
  if (!pedido || pedido.origen !== "mercadopago") return 0;
  const total = Number(pedido.total) || 0;
  return (total * comisionMpPorcentaje(pedido.mp_metodo, cfg)) / 100;
}

// ===== Cadena de precios desde el costo del café =====
// costo del kilo → costo del café por drip bag → + insumos → precio de venta.
//
// Todas reciben `cfg`, que trae los números sensibles desde la base:
//   { fijoUnidad, fijoPack, margenUnidad, gramosPorBag, packUnidades, packDescuento }
// Nunca se hardcodean acá: este archivo lo descarga el navegador.

const GRAMOS_KILO = 1000;

// Precio del pack a partir del precio de la unidad (el pack tiene su % OFF).
// Se redondea a múltiplos de $50 para que no queden números feos ($10.423).
function precioPack(precioUnidad, cfg) {
  const unidades = (cfg && cfg.packUnidades) || CONFIG.pack.unidades;
  const off = cfg && cfg.packDescuento != null ? cfg.packDescuento : CONFIG.pack.descuento;
  return redondearPrecio(Math.round((precioUnidad * unidades * (100 - off)) / 100), 50);
}

// Lo que cuesta el café que entra en una drip bag
function costoCafePorUnidad(costoKilo, cfg) {
  const gramos = (cfg && cfg.gramosPorBag) || CONFIG.drip.gramosPorUnidad;
  return ((Number(costoKilo) || 0) / GRAMOS_KILO) * gramos;
}

// Costo total de una drip bag (café + insumos)
function costoUnidad(costoKilo, cfg) {
  return costoCafePorUnidad(costoKilo, cfg) + ((cfg && cfg.fijoUnidad) || 0);
}

// Costo total de un pack (el café de todas sus bags + los insumos del pack)
function costoPack(costoKilo, cfg) {
  const unidades = (cfg && cfg.packUnidades) || CONFIG.pack.unidades;
  return costoCafePorUnidad(costoKilo, cfg) * unidades + ((cfg && cfg.fijoPack) || 0);
}

// Precio de venta de la unidad, aplicando el margen objetivo
function precioUnidadDesdeCosto(costoKilo, cfg) {
  const margen = (cfg && cfg.margenUnidad) || 0;
  return Math.round(costoUnidad(costoKilo, cfg) / (1 - margen / 100));
}

// Operación inversa: qué costo del kilo explica un precio de venta dado
function costoKiloDesdePrecio(precioUnidad, cfg) {
  const margen = (cfg && cfg.margenUnidad) || 0;
  const gramos = (cfg && cfg.gramosPorBag) || CONFIG.drip.gramosPorUnidad;
  const cafe = Number(precioUnidad) * (1 - margen / 100) - ((cfg && cfg.fijoUnidad) || 0);
  return Math.max(0, Math.round((cafe / gramos) * GRAMOS_KILO));
}

// % de margen real que queda en el pack con el precio calculado
function margenPack(costoKilo, precioDelPack, cfg) {
  if (!precioDelPack) return 0;
  return Math.round((1 - costoPack(costoKilo, cfg) / precioDelPack) * 100);
}

// % de margen real de la unidad con el precio que se fijó a mano (1 decimal).
// Sirve para ver el costo de "redondear" un precio feo ($2.202 → $2.200).
function margenUnidadReal(costoKilo, precioUnidad, cfg) {
  if (!precioUnidad) return 0;
  return Math.round((1 - costoUnidad(costoKilo, cfg) / precioUnidad) * 1000) / 10;
}

// % de margen real de un producto simple: costo cargado a mano vs precio de
// venta (1 decimal). Null si falta el costo o el precio.
function margenSimple(costo, precio) {
  if (!(costo > 0) || !(precio > 0)) return null;
  return Math.round((1 - costo / precio) * 1000) / 10;
}

// Redondea a un múltiplo lindo (por defecto, de a $50): 2202 → 2200
function redondearPrecio(precio, multiplo = 50) {
  const m = Number(multiplo) > 0 ? Number(multiplo) : 50;
  return Math.round(Number(precio) / m) * m;
}

// Presentaciones activas de un producto (vienen embebidas desde la base)
function presentacionesDe(producto) {
  return (producto.presentaciones || [])
    .filter((x) => x.activo)
    .sort((a, b) => a.unidades_stock - b.unidades_stock);
}

// % de ahorro de una presentación multiunidad vs. comprar sueltas (para mostrar)
function ahorroDe(producto, pres) {
  if (pres.unidades_stock <= 1) return 0;
  const unidad = presentacionesDe(producto).find((x) => x.unidades_stock === 1);
  if (!unidad) return 0;
  return Math.round((1 - pres.precio / (unidad.precio * pres.unidades_stock)) * 100);
}

// Máximo de líneas (presentaciones distintas) que acepta un pedido
const MAX_LINEAS_PEDIDO = 60;

// Calcula un pedido completo.
//   items:    [{ presentacion: <id de presentación>, qty }]
//   opciones: { cupon: <objeto cupón o null>, canjePuntos: bool, puntosDisponibles: int|null,
//               envioCosto: <número ya cotizado con Zipnova, o 0/undefined si es retiro> }
//   datos:    { productos: [<producto con presentaciones>] }
// Devuelve { ok: true, ...desglose } o { ok: false, error }
function calcularPedido(items, opciones, datos) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, error: "El carrito está vacío" };
  }

  // Un carrito real no llega ni cerca: es un tope contra pedidos armados a mano
  if (items.length > MAX_LINEAS_PEDIDO) {
    return { ok: false, error: "El carrito tiene demasiados productos distintos" };
  }

  const lineas = [];
  const unidadesPorProducto = {};

  for (const it of items) {
    if (!it || typeof it !== "object") {
      return { ok: false, error: "Hay un producto inválido en el carrito" };
    }
    let producto = null;
    let pres = null;
    for (const p of datos.productos) {
      const encontrada = (p.presentaciones || []).find((x) => x.id === it.presentacion);
      if (encontrada) {
        producto = p;
        pres = encontrada;
        break;
      }
    }
    if (!producto || !pres || !pres.activo || !producto.activo) {
      return { ok: false, error: `Producto no disponible: ${it.presentacion}` };
    }

    const qty = Number.parseInt(it.qty, 10);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      return { ok: false, error: `Cantidad inválida (${producto.nombre})` };
    }

    const unidades = pres.unidades_stock * qty;
    unidadesPorProducto[producto.id] = (unidadesPorProducto[producto.id] || 0) + unidades;
    if (unidadesPorProducto[producto.id] > producto.stock) {
      return {
        ok: false,
        error:
          producto.stock === 0
            ? `${producto.nombre} está agotado`
            : `Stock insuficiente de ${producto.nombre} (quedan ${producto.stock} drip bags)`,
      };
    }

    lineas.push({
      producto_id: producto.id,
      presentacion_id: pres.id,
      nombre: producto.nombre,
      presentacionNombre: pres.nombre,
      esPack: pres.unidades_stock > 1,
      esDrip: producto.tipo !== "simple" && pres.unidades_stock === 1,
      precioUnitario: pres.precio,
      qty,
      unidades,
      subtotal: pres.precio * qty,
    });
  }

  const subtotal = lineas.reduce((a, l) => a + l.subtotal, 0);
  const unidades = lineas.reduce((a, l) => a + l.unidades, 0);

  // Descuento por cantidad: solo unidades sueltas (los packs ya tienen su descuento)
  const sueltas = lineas.filter((l) => !l.esPack);
  const unidadesSueltas = sueltas.reduce((a, l) => a + l.unidades, 0);
  const subtotalSueltas = sueltas.reduce((a, l) => a + l.subtotal, 0);
  const descuentoCantidad =
    unidadesSueltas >= CONFIG.descuentoCantidad
      ? Math.round((subtotalSueltas * CONFIG.descuentoPorcentaje) / 100)
      : 0;

  // Cupón (objeto ya traído de la base; acá se validan mínimo y monto)
  let descuentoCupon = 0;
  let cupon = null;
  if (opciones.cupon) {
    const c = opciones.cupon;
    if (!c.activo) return { ok: false, error: "Cupón inválido" };
    const base = subtotal - descuentoCantidad;
    if (base < (c.minimo || 0)) {
      return {
        ok: false,
        error: `El cupón ${c.codigo} es para pedidos desde $${c.minimo.toLocaleString("es-AR")}`,
      };
    }
    if (c.tipo === "2x1_drip") {
      // 2×1 en drip bags individuales: exige al menos 2 drip bags sueltas y
      // bonifica la(s) más barata(s), hasta `c.valor` (1 = una sola drip bag).
      const preciosDrip = [];
      for (const l of lineas) {
        if (!l.esDrip) continue;
        for (let i = 0; i < l.qty; i++) preciosDrip.push(l.precioUnitario);
      }
      if (preciosDrip.length < 2) {
        return {
          ok: false,
          error: `El cupón ${c.codigo} es 2×1 en drip bags: agregá al menos 2 drip bags individuales`,
        };
      }
      preciosDrip.sort((a, b) => a - b);
      const tope = Math.max(1, Math.floor(Number(c.valor) || 1));
      const gratis = Math.min(Math.floor(preciosDrip.length / 2), tope);
      const suma = preciosDrip.slice(0, gratis).reduce((t, p) => t + p, 0);
      descuentoCupon = Math.max(0, Math.min(base, Math.round(suma)));
    } else {
      // Ningún cupón descuenta más que el pedido, aunque esté mal cargado (150%)
      descuentoCupon = Math.max(
        0,
        Math.min(base, c.tipo === "porcentaje" ? Math.round((base * c.valor) / 100) : c.valor)
      );
    }
    cupon = c.codigo;
  }

  // Canje de puntos Club Merla
  let descuentoPuntos = 0;
  let puntosCanjeados = 0;
  if (opciones.canjePuntos) {
    if (
      opciones.puntosDisponibles != null &&
      opciones.puntosDisponibles < CONFIG.fidelidad.canjePuntos
    ) {
      return { ok: false, error: "No tenés puntos suficientes para canjear" };
    }
    const restante = subtotal - descuentoCantidad - descuentoCupon;
    if (restante < CONFIG.fidelidad.canjeDescuento * 2) {
      return {
        ok: false,
        error: `Para canjear puntos el pedido debe superar $${(CONFIG.fidelidad.canjeDescuento * 2).toLocaleString("es-AR")}`,
      };
    }
    descuentoPuntos = CONFIG.fidelidad.canjeDescuento;
    puntosCanjeados = CONFIG.fidelidad.canjePuntos;
  }

  // El costo de envío ya viene cotizado (con Zipnova, resuelto fuera de este
  // archivo: acá no se hacen llamadas de red). Los puntos Club Merla se ganan
  // sobre lo que se compra, no sobre el flete.
  const envioCosto = Math.max(0, Math.round(Number(opciones.envioCosto) || 0));
  const totalSinEnvio = subtotal - descuentoCantidad - descuentoCupon - descuentoPuntos;
  const total = totalSinEnvio + envioCosto;
  const puntosGanados = Math.floor(totalSinEnvio / 100) * CONFIG.fidelidad.puntosPorCien;

  return {
    ok: true,
    lineas,
    subtotal,
    unidades,
    unidadesSueltas,
    descuentoCantidad,
    descuentoCupon,
    cupon,
    descuentoPuntos,
    puntosCanjeados,
    envioCosto,
    total,
    puntosGanados,
  };
}

// Export para Node (funciones de Netlify); en el browser quedan como globales.
// Descuentos de un pedido cargado a mano, sobre los precios que fijó el admin.
// Son opcionales: el precio suele estar negociado y sumarlos solos descontaría
// dos veces. Se aplican en el mismo orden que la tienda: cantidad, cupón y, sobre
// lo que queda, transferencia. Lo usan el formulario (para mostrar) y el backend.
//   lineas: [{ precioUnitario, qty, unidades, esPack }]
function calcularDescuentosManual(lineas, { cupon = null, aplicarCantidad = false, aplicarTransferencia = false, redondeoTransferencia } = {}) {
  // El precio acordado puede tener centavos ($1.166,67 c/u), pero los pedidos se
  // guardan en pesos enteros: cada línea se redondea, y los totales salen de ahí.
  const totalLinea = (l) => Math.round(l.precioUnitario * l.qty);
  const subtotal = lineas.reduce((t, l) => t + totalLinea(l), 0);
  const sueltas = lineas.filter((l) => !l.esPack);
  const unidadesSueltas = sueltas.reduce((t, l) => t + l.unidades, 0);
  const subtotalSueltas = sueltas.reduce((t, l) => t + totalLinea(l), 0);
  const descuentoCantidad = aplicarCantidad && unidadesSueltas >= CONFIG.descuentoCantidad
    ? Math.round((subtotalSueltas * CONFIG.descuentoPorcentaje) / 100)
    : 0;

  const base = subtotal - descuentoCantidad;
  let descuentoCupon = 0;
  if (cupon) {
    if (base < (cupon.minimo || 0)) {
      return { ok: false, error: `El cupón ${cupon.codigo} es para pedidos desde $${cupon.minimo.toLocaleString("es-AR")}` };
    }
    if (cupon.tipo === "2x1_drip") {
      const preciosDrip = [];
      for (const l of lineas) {
        if (!l.esDrip) continue;
        for (let i = 0; i < l.qty; i++) preciosDrip.push(l.precioUnitario);
      }
      if (preciosDrip.length < 2) {
        return {
          ok: false,
          error: `El cupón ${cupon.codigo} es 2×1 en drip bags: agregá al menos 2 drip bags individuales`,
        };
      }
      preciosDrip.sort((a, b) => a - b);
      const tope = Math.max(1, Math.floor(Number(cupon.valor) || 1));
      const gratis = Math.min(Math.floor(preciosDrip.length / 2), tope);
      const suma = preciosDrip.slice(0, gratis).reduce((t, p) => t + p, 0);
      descuentoCupon = Math.max(0, Math.min(base, Math.round(suma)));
    } else {
      descuentoCupon = Math.max(0, Math.min(base, cupon.tipo === "porcentaje" ? Math.round((base * cupon.valor) / 100) : cupon.valor));
    }
  }

  const resto = base - descuentoCupon;
  const descuentoPago = aplicarTransferencia ? resto - precioTransferencia(resto, redondeoTransferencia) : 0;
  return { ok: true, subtotal, descuentoCantidad, descuentoCupon, descuentoPago, total: resto - descuentoPago };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONFIG, METODOS_MP, METODOS_PAGO_MANUAL, CATEGORIAS_FIJAS, limpiarCategoria, esCategoriaPropia, ESTADOS_ENTREGA, urlTracking, ORIGENES_MANUALES, calcularDescuentosManual, comisionMpPorcentaje, comisionMpDe,
    presentacionesDe, ahorroDe, precioTransferencia, numeroPedido, calcularPedido,
    precioPack, costoCafePorUnidad, costoUnidad, costoPack,
    precioUnidadDesdeCosto, costoKiloDesdePrecio, margenPack,
    margenUnidadReal, margenSimple, redondearPrecio,
  };
}

/* Generador de Hoja de Entrega con QR
 * Extracción por patrones (regex) desde texto pegado o PDF (vía pdf.js).
 * Genera 4 QR: ubicación (Maps), WhatsApp, datos del cliente (vCard), teléfono directo.
 */

if (window["pdfjsLib"]) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

/* ---------- Utilidades de extracción por patrones ---------- */

function limpiarEspacios(s) {
  return (s || "").replace(/\s+/g, " ").trim();
}

function extraerEmail(texto) {
  const m = texto.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return m ? m[0] : "";
}

function extraerTelefono(texto) {
  // Primero busca con etiqueta explícita (tel, cel, whatsapp, wpp)
  const etiquetado = texto.match(
    /(?:tel[eé]fono|tel|cel(?:ular)?|whatsapp|wpp)\s*[:\-]?\s*([+\d][\d\s\-().]{6,}\d)/i
  );
  if (etiquetado) return limpiarEspacios(etiquetado[1]);

  // Si no, busca cualquier secuencia numérica larga tipo teléfono
  const generico = texto.match(/(\+?\d[\d\s\-()]{7,}\d)/);
  return generico ? limpiarEspacios(generico[1]) : "";
}

function extraerNombreCliente(texto) {
  const etiquetado = texto.match(
    /(?:cliente|nombre|raz[oó]n social)\s*[:\-]\s*([^\n\r]+)/i
  );
  if (etiquetado) return limpiarEspacios(etiquetado[1]);

  // Constancias fiscales (ARCA/AFIP): la razón social suele estar en la misma
  // línea, justo antes de "CUIT: NN-NNNNNNNN-N"
  const lineaConCuit = texto
    .split(/\r?\n/)
    .find((l) => /CUIT\s*:?\s*\d{2}-?\d{7,8}-?\d/i.test(l));
  if (lineaConCuit) {
    const antes = lineaConCuit.split(/CUIT/i)[0];
    if (antes && limpiarEspacios(antes).length > 2) return limpiarEspacios(antes);
  }

  // fallback: primera línea no vacía que no sea un email/teléfono/encabezado genérico
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const linea of lineas) {
    if (
      linea.length > 2 &&
      !/@/.test(linea) &&
      !/^\+?\d[\d\s\-()]{6,}$/.test(linea) &&
      !/^constancia\b/i.test(linea) &&
      !/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(linea)
    ) {
      return linea;
    }
  }
  return "";
}

function extraerDireccion(texto) {
  const etiquetado = texto.match(
    /(?:direcci[oó]n|entregar en|ubicaci[oó]n|lugar de entrega)\s*[:\-]\s*([^\n\r]+)/i
  );
  if (etiquetado) return limpiarEspacios(etiquetado[1]);

  // Busca un link de Google Maps si lo hay
  const link = texto.match(/https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s]*/i);
  if (link) return link[0];

  // Constancias fiscales (ARCA/AFIP): "DOMICILIO FISCAL" seguido de 2-3 líneas
  // con calle/barrio, localidad y código postal/provincia
  const domicilioFiscal = texto.match(
    /domicilio\s+fiscal[^\n]*\n([\s\S]{0,180}?)(?:\n\s*\n|vigencia|impuestos|jurisdicciones|actividades|los datos contenidos|$)/i
  );
  if (domicilioFiscal) {
    const lineas = domicilioFiscal[1]
      .split(/\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (lineas.length) return limpiarEspacios(lineas.join(", "));
  }

  const etiquetadoDomicilio = texto.match(/domicilio\s*[:\-]\s*([^\n\r]+)/i);
  if (etiquetadoDomicilio) return limpiarEspacios(etiquetadoDomicilio[1]);

  // fallback: línea que contenga palabras típicas de dirección
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const linea of lineas) {
    if (/\b(av|avda|avenida|calle|ruta|km|n[°º]|dpto|piso|localidad|barrio)\b/i.test(linea)) {
      return linea;
    }
  }
  return "";
}

function extraerLinkMaps(texto) {
  const link = texto.match(/https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps)[^\s]*/i);
  return link ? link[0] : "";
}

function extraerSerie(texto) {
  // Cubre "N° de serie: X", "Nro. serie X" y también el orden inverso
  // habitual en fichas de equipos: "SERIE N°: X" / "SERIE: X"
  const etiquetado = texto.match(
    /(?:n[uú]mero\s*de\s*serie|n[°º]?\s*de\s*serie|nro\.?\s*serie|serie\s*n[°º]?|serial(?:\s*number)?|s\/n)\s*[:\-]?\s*([A-Za-z0-9\-\/\.]{3,})/i
  );
  return etiquetado ? limpiarEspacios(etiquetado[1]) : "";
}

function extraerCaracteristicas(texto, serieEncontrada) {
  const etiquetado = texto.match(
    /(?:caracter[ií]sticas|modelo)\s*[:\-]?\s*([^\n\r]+(?:\n[^\n\r]+)*)/i
  );
  if (etiquetado) return limpiarEspacios(etiquetado[1]);

  // fallback: el texto completo menos la línea de serie, recortado
  let resto = texto;
  if (serieEncontrada) {
    resto = resto.replace(serieEncontrada, "");
  }
  resto = limpiarEspacios(resto);
  return resto.length > 300 ? resto.slice(0, 300) + "…" : resto;
}

/* ---------- Lectura de PDF con pdf.js ---------- */

async function leerTextoDePDF(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  let textoCompleto = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();

    // pdf.js entrega los items de texto sin saltos de línea: hay que
    // reconstruirlos comparando la coordenada Y de cada item para que
    // las expresiones regulares que buscan por línea funcionen bien.
    let lineaActual = "";
    let yAnterior = null;
    for (const item of content.items) {
      const y = item.transform[5];
      if (yAnterior !== null && Math.abs(y - yAnterior) > 2) {
        textoCompleto += lineaActual.trim() + "\n";
        lineaActual = "";
      }
      lineaActual += item.str + " ";
      yAnterior = y;
    }
    textoCompleto += lineaActual.trim() + "\n";
  }
  return textoCompleto;
}

/* ---------- Conexión PDF -> textarea por sección ---------- */

function conectarPDF(prefijo, onExtraido) {
  const input = document.getElementById(`${prefijo}-pdf`);
  const nombreSpan = document.getElementById(`${prefijo}-pdf-name`);
  const textarea = document.getElementById(`${prefijo}-texto`);

  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    nombreSpan.textContent = `Leyendo ${file.name}...`;
    try {
      const texto = await leerTextoDePDF(file);
      textarea.value = texto.trim();
      nombreSpan.textContent = `${file.name} ✓ datos extraídos`;
      // Al cargar el PDF, se extrae automáticamente — no hace falta apretar el botón.
      if (onExtraido) onExtraido();
    } catch (err) {
      console.error(err);
      nombreSpan.textContent = "Error al leer el PDF";
    }
  });
}

/* ---------- Extracción por sección ---------- */

function extraerCliente() {
  const texto = document.getElementById("cliente-texto").value;
  if (!texto.trim()) return;
  document.getElementById("cliente-nombre").value = extraerNombreCliente(texto);
  document.getElementById("cliente-telefono").value = extraerTelefono(texto);
  document.getElementById("cliente-email").value = extraerEmail(texto);
}

function extraerUbicacion() {
  const texto = document.getElementById("ubicacion-texto").value;
  if (!texto.trim()) return;
  document.getElementById("ubicacion-direccion").value = extraerDireccion(texto);
  document.getElementById("ubicacion-maps-link").value = extraerLinkMaps(texto);
}

function extraerObservaciones(texto) {
  const etiquetado = texto.match(
    /(?:observaciones|nota|requerimiento[s]?\s+especial(?:es)?|entrega\s+especial)\s*[:\-]\s*([^\n\r]+)/i
  );
  return etiquetado ? limpiarEspacios(etiquetado[1]) : "";
}

function extraerMaquina() {
  const texto = document.getElementById("maquina-texto").value;
  if (!texto.trim()) return;
  const serie = extraerSerie(texto);
  document.getElementById("maquina-serie").value = serie;
  document.getElementById("maquina-caracteristicas").value = extraerCaracteristicas(texto, serie);

  // Las observaciones son mayormente manuales (fecha de entrega, pedidos
  // especiales de logística casi nunca están en el PDF de la máquina), pero
  // si el texto trae una etiqueta explícita la tomamos — sin pisar lo que
  // el usuario ya haya escrito a mano.
  const obsField = document.getElementById("maquina-observaciones");
  if (!obsField.value.trim()) {
    const obs = extraerObservaciones(texto);
    if (obs) obsField.value = obs;
  }
}

function conectarExtraccion() {
  document.querySelectorAll(".extract-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      if (target === "cliente") extraerCliente();
      if (target === "ubicacion") extraerUbicacion();
      if (target === "maquina") extraerMaquina();
    });
  });
}

/* ---------- Normalización de teléfono para WhatsApp / tel: ---------- */

function soloDigitos(s) {
  return (s || "").replace(/\D/g, "");
}

function telefonoParaWhatsapp(telefonoRaw) {
  const codigoPais = soloDigitos(document.getElementById("config-codigo-pais").value || "54");
  const esCelularAR = document.getElementById("config-celular-ar").checked;
  let digitos = soloDigitos(telefonoRaw);

  // si ya viene con el código de país al principio, lo dejamos
  if (digitos.startsWith(codigoPais)) {
    return digitos;
  }

  // quita un 0 inicial (característica local) si está
  digitos = digitos.replace(/^0/, "");

  if (esCelularAR) {
    // formato AR para WhatsApp: 54 9 <area> <numero>
    return `${codigoPais}9${digitos}`;
  }
  return `${codigoPais}${digitos}`;
}

function telefonoParaLlamada(telefonoRaw) {
  const codigoPais = soloDigitos(document.getElementById("config-codigo-pais").value || "54");
  let digitos = soloDigitos(telefonoRaw);
  if (!digitos.startsWith(codigoPais)) {
    digitos = digitos.replace(/^0/, "");
    digitos = `${codigoPais}${digitos}`;
  }
  return `+${digitos}`;
}

/* ---------- QR ---------- */

function limpiarQR(contenedorId) {
  const el = document.getElementById(contenedorId);
  el.innerHTML = "";
  return el;
}

// La librería qrcodejs (build de cdnjs que usamos) tiene un bug real: su
// codificador de texto reutiliza un mismo array entre caracteres y no lo
// limpia, así que apenas aparece una tilde, "ñ", "°", etc., TODO el texto
// que sigue se codifica mal y crece muchísimo de tamaño — terminando en
// "code length overflow" incluso con textos cortos. La solución es no
// mandarle nunca caracteres no-ASCII: sacamos tildes/diéresis, cambiamos
// "ñ"/"Ñ" por "n"/"N", "°" y símbolos raros por equivalentes simples.
const REGEX_DIACRITICOS = new RegExp("[\\u0300-\\u036f]", "g");

function paraQR(texto) {
  return (texto || "")
    .normalize("NFD")
    .replace(REGEX_DIACRITICOS, "") // tildes y diéresis
    .replace(/[°ºª]/g, "")
    .replace(/[–—]/g, "-")
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x00-\x7F]/g, ""); // cualquier otro caracter no-ASCII remanente
}

function generarQR(contenedorId, textoOriginal) {
  const el = limpiarQR(contenedorId);
  const texto = paraQR(textoOriginal);
  if (!texto) {
    el.innerHTML = '<span style="font-size:11px;color:#999;">Sin datos suficientes</span>';
    return;
  }

  // Por las dudas (textos realmente muy largos) dejamos además un par de
  // reintentos con menor nivel de corrección y recorte, para no romper la
  // generación del resto de los QR.
  const intentos = [
    { texto, correctLevel: QRCode.CorrectLevel.M },
    { texto, correctLevel: QRCode.CorrectLevel.L },
    { texto: texto.slice(0, 300), correctLevel: QRCode.CorrectLevel.L },
    { texto: texto.slice(0, 120), correctLevel: QRCode.CorrectLevel.L },
  ];

  for (const intento of intentos) {
    try {
      el.innerHTML = "";
      new QRCode(el, {
        text: intento.texto,
        width: 220,
        height: 220,
        correctLevel: intento.correctLevel,
      });
      return;
    } catch (err) {
      console.warn(`QR "${contenedorId}" falló con este intento, probando alternativa:`, err.message);
    }
  }

  el.innerHTML = '<span style="font-size:11px;color:#c00;">No se pudo generar el QR (texto muy largo)</span>';
}

/* ---------- Generar hoja ---------- */

function generarHoja() {
  const nombre = document.getElementById("cliente-nombre").value.trim();
  const telefono = document.getElementById("cliente-telefono").value.trim();
  const email = document.getElementById("cliente-email").value.trim();

  const direccion = document.getElementById("ubicacion-direccion").value.trim();
  const mapsLink = document.getElementById("ubicacion-maps-link").value.trim();

  const serie = document.getElementById("maquina-serie").value.trim();
  const caracteristicas = document.getElementById("maquina-caracteristicas").value.trim();
  const observaciones = document.getElementById("maquina-observaciones").value.trim();

  // Líneas principales
  document.getElementById("sheet-maquina").textContent =
    [serie ? `N° ${serie}` : "", caracteristicas, observaciones ? `⚠ ${observaciones}` : ""]
      .filter(Boolean)
      .join(" — ") || "—";
  document.getElementById("sheet-cliente").textContent = nombre || "—";
  document.getElementById("sheet-direccion").textContent = direccion || mapsLink || "—";

  document.getElementById("sheet-fecha").textContent = new Date().toLocaleDateString("es-AR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // QR 1: Ubicación (Maps)
  const urlMaps =
    mapsLink || (direccion ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(direccion)}` : "");
  generarQR("qr-maps", urlMaps);

  // QR 2: WhatsApp
  const numeroWA = telefono ? telefonoParaWhatsapp(telefono) : "";
  const urlWhatsapp = numeroWA ? `https://wa.me/${numeroWA}` : "";
  generarQR("qr-whatsapp", urlWhatsapp);

  // QR 3: Datos del cliente (vCard). Se mantiene una nota breve —el detalle
  // completo de la máquina ya va escrito en la hoja y en el QR de ubicación/
  // WhatsApp— para evitar textos demasiado largos que algunos lectores de QR
  // (y la librería de generación) no procesan bien.
  const nota = [
    serie ? `Maquina N Serie: ${serie}` : "",
    observaciones ? `Obs: ${observaciones}` : "",
    direccion ? `Entrega en: ${direccion}` : "",
  ]
    .filter(Boolean)
    .join(" | ")
    .slice(0, 220);

  const vCard = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${nombre || "Cliente"}`,
    telefono ? `TEL;TYPE=CELL:${telefono}` : "",
    email ? `EMAIL:${email}` : "",
    nota ? `NOTE:${nota}` : "",
    "END:VCARD",
  ]
    .filter(Boolean)
    .join("\n");
  generarQR("qr-cliente", nombre || telefono || email ? vCard : "");

  // QR 4: Teléfono directo
  const urlTel = telefono ? `tel:${telefonoParaLlamada(telefono)}` : "";
  generarQR("qr-tel", urlTel);

  document.querySelector(".app").style.display = "none";
  document.getElementById("print-sheet").style.display = "block";
  window.scrollTo(0, 0);
}

/* ---------- Init ---------- */

document.addEventListener("DOMContentLoaded", () => {
  conectarPDF("cliente", extraerCliente);
  conectarPDF("ubicacion", extraerUbicacion);
  conectarPDF("maquina", extraerMaquina);
  conectarExtraccion();

  document.getElementById("generar-btn").addEventListener("click", generarHoja);
  document.getElementById("imprimir-btn").addEventListener("click", () => window.print());
  document.getElementById("volver-btn").addEventListener("click", () => {
    document.getElementById("print-sheet").style.display = "none";
    document.querySelector(".app").style.display = "block";
  });
});

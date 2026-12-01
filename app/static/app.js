/* PDF Suite – frontend (vanilla JS, sin dependencias externas) */
"use strict";

const CATS = {
  org:  { name: "Organizar",        color: "var(--c-org)" },
  opt:  { name: "Optimizar",        color: "var(--c-opt)" },
  to:   { name: "Convertir a PDF",  color: "var(--c-to)" },
  from: { name: "Convertir desde PDF", color: "var(--c-from)" },
  edit: { name: "Editar",           color: "var(--c-edit)" },
  sec:  { name: "Seguridad",        color: "var(--c-sec)" },
};

const PDF = ".pdf,application/pdf";
const IMGS = ".jpg,.jpeg,.png,.bmp,.gif,.tif,.tiff,.webp,.heic,.heif,image/*";
const RANGE_HINT = "Ej.: 1-3,5,8- (vacío = todas)";
const POS9 = "pos";

const TOOLS = [
  // ---------- Organizar
  { id: "merge", cat: "org", name: "Unir PDF", desc: "Combina varios PDF en un solo documento, en el orden que elijas.",
    endpoint: "merge", accept: PDF, multi: true, min: 2, icon: "M4 6h7v12H4zM13 6h7v12h-7z", fields: [] },
  { id: "split", cat: "org", name: "Dividir PDF", desc: "Separa páginas o rangos en archivos independientes.",
    endpoint: "split", accept: PDF, icon: "M4 4h16v7H4zM4 13h16v7H4z",
    fields: [
      { name: "mode", type: "radio", label: "Modo", value: "ranges", options: [
        ["ranges", "Por rangos", "Cada rango genera un PDF"],
        ["every", "Cada N páginas", "Divide en bloques fijos"],
        ["extract", "Extraer páginas", "Las páginas elegidas en un solo PDF"]] },
      { name: "ranges", type: "text", label: "Rangos", value: "", hint: "Ej.: 1-3, 4-6, 7- (cada grupo separado por coma)", show: v => v.mode !== "every" },
      { name: "every", type: "number", label: "Páginas por archivo", value: 1, min: 1, show: v => v.mode === "every" },
      { name: "merge_output", type: "check", label: "Unir los rangos en un solo PDF", show: v => v.mode === "ranges" },
    ] },
  { id: "remove-pages", cat: "org", name: "Eliminar páginas", desc: "Quita las páginas que no necesitas.",
    endpoint: "remove-pages", accept: PDF, icon: "M6 7h12M9 7V4h6v3M7 7l1 13h8l1-13",
    fields: [{ name: "pages", type: "text", label: "Páginas a eliminar", hint: "Ej.: 2,4-6", required: true }] },
  { id: "extract-pages", cat: "org", name: "Extraer páginas", desc: "Crea un PDF nuevo solo con las páginas elegidas.",
    endpoint: "split", accept: PDF, icon: "M5 4h10l4 4v12H5zM9 13h6M12 10v6",
    fields: [{ name: "mode", type: "hidden", value: "extract" },
             { name: "ranges", type: "text", label: "Páginas a extraer", hint: "Ej.: 1,3,5-7", required: true }] },
  { id: "organize", cat: "org", name: "Organizar PDF", desc: "Reordena, rota, duplica, elimina o agrega páginas en blanco.",
    endpoint: "organize", accept: PDF, editor: "organize", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", fields: [] },
  { id: "rotate", cat: "org", name: "Rotar PDF", desc: "Gira todas o algunas páginas.",
    endpoint: "rotate", accept: PDF, multi: true, icon: "M20 12a8 8 0 1 1-3-6.2M20 4v5h-5",
    fields: [
      { name: "angle", type: "radio", label: "Ángulo", value: "90", options: [["90", "90° derecha"], ["180", "180°"], ["270", "90° izquierda"]] },
      { name: "pages", type: "text", label: "Páginas", hint: RANGE_HINT },
    ] },

  // ---------- Optimizar
  { id: "compress", cat: "opt", name: "Comprimir PDF", desc: "Reduce el tamaño manteniendo la mejor calidad posible.",
    endpoint: "compress", accept: PDF, multi: true, icon: "M8 3v5l4 3 4-3V3M8 21v-5l4-3 4 3v5",
    fields: [{ name: "level", type: "radio", label: "Nivel de compresión", value: "recommended", options: [
      ["extreme", "Extrema", "Menor tamaño, menos calidad (72 ppp)"],
      ["recommended", "Recomendada", "Buen equilibrio (150 ppp)"],
      ["low", "Baja", "Alta calidad (200 ppp)"]] }] },
  { id: "repair", cat: "opt", name: "Reparar PDF", desc: "Intenta recuperar PDF dañados o que no abren.",
    endpoint: "repair", accept: PDF, icon: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-2.5z", fields: [] },
  { id: "ocr", cat: "opt", name: "OCR PDF", desc: "Convierte PDF escaneados en documentos con texto seleccionable y buscable.",
    endpoint: "ocr", accept: PDF, icon: "M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 9h8M8 12h8M8 15h5",
    fields: [
      { name: "langs", type: "select", label: "Idioma del documento", value: "spa+eng", options: [["spa+eng", "Español + Inglés"], ["spa", "Español"], ["eng", "Inglés"]] },
      { name: "force", type: "check", label: "Forzar OCR (rasteriza páginas que ya tienen texto)" },
      { name: "deskew", type: "check", label: "Enderezar páginas torcidas", value: true, show: v => v.force },
    ] },
  { id: "pdfa", cat: "opt", name: "PDF a PDF/A", desc: "Formato ISO para archivo y conservación a largo plazo.",
    endpoint: "pdf-to-pdfa", accept: PDF, icon: "M5 4h14v16H5zM9 16l3-8 3 8M10 13h4",
    fields: [{ name: "level", type: "select", label: "Nivel", value: "2", options: [["1", "PDF/A-1b"], ["2", "PDF/A-2b (recomendado)"], ["3", "PDF/A-3b"]] }] },

  // ---------- Convertir a PDF
  { id: "word-to-pdf", cat: "to", name: "Word a PDF", desc: "Convierte DOC, DOCX, ODT, RTF y TXT a PDF.",
    endpoint: "office-to-pdf", accept: ".doc,.docx,.odt,.rtf,.txt", multi: true, badge: "W",
    fields: [{ name: "merge_output", type: "check", label: "Unir todo en un solo PDF" }] },
  { id: "excel-to-pdf", cat: "to", name: "Excel a PDF", desc: "Convierte hojas XLS, XLSX, ODS y CSV a PDF.",
    endpoint: "office-to-pdf", accept: ".xls,.xlsx,.ods,.csv", multi: true, badge: "X",
    fields: [{ name: "merge_output", type: "check", label: "Unir todo en un solo PDF" }] },
  { id: "ppt-to-pdf", cat: "to", name: "PowerPoint a PDF", desc: "Convierte presentaciones PPT, PPTX y ODP a PDF.",
    endpoint: "office-to-pdf", accept: ".ppt,.pptx,.pps,.ppsx,.odp", multi: true, badge: "P",
    fields: [{ name: "merge_output", type: "check", label: "Unir todo en un solo PDF" }] },
  { id: "jpg-to-pdf", cat: "to", name: "Imagen a PDF", desc: "Convierte JPG, PNG, TIFF y otras imágenes a PDF.",
    endpoint: "images-to-pdf", accept: IMGS, multi: true, icon: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
    fields: [
      { name: "pagesize", type: "select", label: "Tamaño de página", value: "a4", options: [["a4", "A4"], ["letter", "Carta"], ["fit", "Igual a la imagen"]] },
      { name: "orientation", type: "select", label: "Orientación", value: "auto", options: [["auto", "Automática"], ["portrait", "Vertical"], ["landscape", "Horizontal"]], show: v => v.pagesize !== "fit" },
      { name: "margin", type: "select", label: "Margen", value: "none", options: [["none", "Sin margen"], ["small", "Pequeño"], ["big", "Grande"]] },
    ] },
  { id: "scan-to-pdf", cat: "to", name: "Escanear a PDF", desc: "Usa la cámara del móvil para capturar documentos y crear un PDF.",
    endpoint: "images-to-pdf", accept: "image/*", capture: true, multi: true, icon: "M4 8h3l2-3h6l2 3h3v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    fields: [{ name: "pagesize", type: "hidden", value: "a4" }, { name: "margin", type: "hidden", value: "small" }] },
  { id: "html-to-pdf", cat: "to", name: "HTML a PDF", desc: "Convierte una página web (URL) o archivo HTML a PDF.",
    endpoint: "html-to-pdf", accept: ".html,.htm", optionalFile: true, icon: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
    fields: [
      { name: "url", type: "url", label: "URL de la página", hint: "O sube un archivo .html" },
      { name: "pagesize", type: "select", label: "Tamaño", value: "A4", options: [["A4", "A4"], ["letter", "Carta"]] },
      { name: "landscape", type: "check", label: "Horizontal" },
    ] },

  // ---------- Convertir desde PDF
  { id: "pdf-to-word", cat: "from", name: "PDF a Word", desc: "Convierte PDF a DOCX editable.",
    endpoint: "pdf-to-word", accept: PDF, badge: "W", fields: [] },
  { id: "pdf-to-excel", cat: "from", name: "PDF a Excel", desc: "Extrae tablas del PDF a una hoja XLSX.",
    endpoint: "pdf-to-excel", accept: PDF, badge: "X", fields: [] },
  { id: "pdf-to-ppt", cat: "from", name: "PDF a PowerPoint", desc: "Convierte cada página en una diapositiva PPTX.",
    endpoint: "pdf-to-powerpoint", accept: PDF, badge: "P", fields: [] },
  { id: "pdf-to-jpg", cat: "from", name: "PDF a imagen", desc: "Convierte páginas a JPG/PNG o extrae las imágenes del PDF.",
    endpoint: "pdf-to-images", accept: PDF, icon: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
    fields: [
      { name: "mode", type: "radio", label: "Modo", value: "pages", options: [["pages", "Página a imagen", "Cada página se convierte en una imagen"], ["extract", "Extraer imágenes", "Obtiene las imágenes incrustadas"]] },
      { name: "fmt", type: "select", label: "Formato", value: "jpg", options: [["jpg", "JPG"], ["png", "PNG"]] },
      { name: "dpi", type: "select", label: "Calidad", value: "150", options: [["96", "Normal (96 ppp)"], ["150", "Alta (150 ppp)"], ["300", "Impresión (300 ppp)"]], show: v => v.mode === "pages" },
      { name: "pages", type: "text", label: "Páginas", hint: RANGE_HINT },
    ] },
  { id: "pdf-to-text", cat: "from", name: "PDF a texto", desc: "Extrae todo el texto a un archivo TXT.",
    endpoint: "pdf-to-text", accept: PDF, badge: "TXT", fields: [] },

  // ---------- Editar
  { id: "edit", cat: "edit", name: "Editar PDF", desc: "Agrega texto, imágenes, resaltados, recuadros o tapa contenido.",
    endpoint: "edit", accept: PDF, editor: "edit", icon: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", fields: [] },
  { id: "sign", cat: "edit", name: "Firmar PDF", desc: "Dibuja, escribe o sube tu firma y colócala en el documento.",
    endpoint: "sign", accept: PDF, editor: "sign", icon: "M3 17c3-1 4-8 7-8s1 7 4 7 3-4 4-4 1 3 3 3M3 21h18", fields: [] },
  { id: "watermark", cat: "edit", name: "Marca de agua", desc: "Estampa texto o una imagen sobre las páginas.",
    endpoint: "watermark", accept: PDF, icon: "M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z",
    fields: [
      { name: "kind", type: "radio", label: "Tipo", value: "text", options: [["text", "Texto"], ["image", "Imagen"]] },
      { name: "text", type: "text", label: "Texto", value: "CONFIDENCIAL", show: v => v.kind === "text" },
      { name: "image", type: "file", label: "Imagen", accept: "image/*", show: v => v.kind === "image" },
      { name: "size", type: "number", label: "Tamaño de letra", value: 60, min: 8, max: 300, show: v => v.kind === "text" },
      { name: "scale", type: "range", label: "Tamaño de imagen (% del ancho)", value: 0.4, min: 0.05, max: 1, step: 0.05, show: v => v.kind === "image" },
      { name: "color", type: "color", label: "Color", value: "#cc0000", show: v => v.kind === "text" },
      { name: "opacity", type: "range", label: "Opacidad", value: 0.3, min: 0.05, max: 1, step: 0.05 },
      { name: "rotation", type: "number", label: "Rotación (grados)", value: 45, show: v => v.kind === "text" },
      { name: "position", type: POS9, label: "Posición", value: "center" },
      { name: "mosaic", type: "check", label: "Mosaico (repetir por toda la página)" },
      { name: "layer", type: "select", label: "Capa", value: "over", options: [["over", "Sobre el contenido"], ["under", "Debajo del contenido"]] },
      { name: "pages", type: "text", label: "Páginas", hint: RANGE_HINT },
    ] },
  { id: "page-numbers", cat: "edit", name: "Numerar páginas", desc: "Agrega números de página con la posición y formato que quieras.",
    endpoint: "page-numbers", accept: PDF, badge: "123",
    fields: [
      { name: "position", type: POS9, label: "Posición", value: "bottom-center" },
      { name: "template", type: "select", label: "Formato", value: "{n}", options: [["{n}", "1"], ["Página {n}", "Página 1"], ["{n} / {total}", "1 / 10"], ["Página {n} de {total}", "Página 1 de 10"], ["- {n} -", "- 1 -"]] },
      { name: "start", type: "number", label: "Empezar en", value: 1, min: 0 },
      { name: "pages", type: "text", label: "Páginas a numerar", hint: "Ej.: 2- para omitir la portada" },
      { name: "size", type: "number", label: "Tamaño de letra", value: 11, min: 6, max: 72 },
      { name: "color", type: "color", label: "Color", value: "#000000" },
    ] },
  { id: "crop", cat: "edit", name: "Recortar PDF", desc: "Elimina márgenes en blanco o recorta un área fija.",
    endpoint: "crop", accept: PDF, icon: "M6 2v16h16M2 6h16v16",
    fields: [
      { name: "mode", type: "radio", label: "Modo", value: "auto", options: [["auto", "Automático", "Quita los bordes en blanco"], ["manual", "Márgenes fijos (mm)"]] },
      { name: "padding", type: "number", label: "Margen a conservar (mm)", value: 5, min: 0, show: v => v.mode === "auto" },
      { name: "top", type: "number", label: "Superior (mm)", value: 10, min: 0, show: v => v.mode === "manual" },
      { name: "bottom", type: "number", label: "Inferior (mm)", value: 10, min: 0, show: v => v.mode === "manual" },
      { name: "left", type: "number", label: "Izquierdo (mm)", value: 10, min: 0, show: v => v.mode === "manual" },
      { name: "right", type: "number", label: "Derecho (mm)", value: 10, min: 0, show: v => v.mode === "manual" },
      { name: "pages", type: "text", label: "Páginas", hint: RANGE_HINT },
    ] },
  { id: "compare", cat: "edit", name: "Comparar PDF", desc: "Muestra lado a lado las diferencias entre dos versiones.",
    endpoint: "compare", accept: PDF, multi: true, min: 2, max: 2, icon: "M4 4h7v16H4zM13 4h7v16h-7zM6 8h3M15 8h3M6 12h3M15 12h3", fields: [] },
  { id: "metadata", cat: "edit", name: "Editar metadatos", desc: "Cambia título, autor, asunto y palabras clave, o bórralos.",
    endpoint: "metadata", accept: PDF, badge: "i",
    fields: [
      { name: "title", type: "text", label: "Título" }, { name: "author", type: "text", label: "Autor" },
      { name: "subject", type: "text", label: "Asunto" }, { name: "keywords", type: "text", label: "Palabras clave" },
      { name: "clear", type: "check", label: "Borrar todos los metadatos existentes" },
    ] },
  { id: "flatten", cat: "edit", name: "Aplanar PDF", desc: "Convierte formularios y anotaciones en contenido fijo.",
    endpoint: "flatten", accept: PDF, icon: "M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4", fields: [] },

  // ---------- Seguridad
  { id: "protect", cat: "sec", name: "Proteger PDF", desc: "Cifra el PDF con contraseña (AES-256) y restringe permisos.",
    endpoint: "protect", accept: PDF, icon: "M6 11h12v9H6zM8 11V7a4 4 0 0 1 8 0v4",
    fields: [
      { name: "password", type: "password", label: "Contraseña para abrir", required: true },
      { name: "password2", type: "password", label: "Repite la contraseña", required: true, local: true },
      { name: "allow_print", type: "check", label: "Permitir imprimir", value: true },
      { name: "allow_copy", type: "check", label: "Permitir copiar texto" },
      { name: "allow_modify", type: "check", label: "Permitir modificar" },
    ] },
  { id: "unlock", cat: "sec", name: "Desbloquear PDF", desc: "Quita la contraseña y restricciones de un PDF (si conoces la clave).",
    endpoint: "unlock", accept: PDF, icon: "M6 11h12v9H6zM8 11V7a4 4 0 0 1 7.5-2",
    fields: [{ name: "password", type: "password", label: "Contraseña (si tiene)" }] },
  { id: "redact", cat: "sec", name: "Censurar PDF", desc: "Elimina de forma permanente texto o áreas sensibles.",
    endpoint: "redact", accept: PDF, editor: "redact", icon: "M4 6h16M4 10h6M14 10h6M4 14h16M4 18h10", fields: [] },
];

const CHAINABLE = TOOLS.filter(t => t.accept === PDF);

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
};
const fmtSize = b => b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(1) + " KB" : (b / 1048576).toFixed(2) + " MB";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function icon(t, size) {
  const el = h("div", { class: "ico", style: { background: CATS[t.cat].color } });
  if (size) Object.assign(el.style, { width: size + "px", height: size + "px" });
  if (t.icon) el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${t.icon}"/></svg>`;
  else el.textContent = t.badge || t.name[0];
  return el;
}

// tema
const themeKey = "pdfsuite-theme";
try { const th = localStorage.getItem(themeKey); if (th) document.documentElement.dataset.theme = th; } catch {}
$("#themeBtn").onclick = () => {
  const dark = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem(themeKey, document.documentElement.dataset.theme); } catch {}
};

let CONFIG = { max_upload_mb: 200 };
fetch("api/config").then(r => r.json()).then(c => { CONFIG = c; applyBrand(c.brand); }).catch(() => {});

function applyBrand(b) {
  if (!b) return;
  const root = document.documentElement.style;
  if (b.color) {
    root.setProperty("--brand", b.color);
    root.setProperty("--brand-2", `color-mix(in srgb, ${b.color} 82%, black)`);
  }
  const brand = $(".brand");
  if (b.logo) {
    brand.innerHTML = "";
    brand.append(h("img", { class: "brand-logo light", src: b.logo, alt: b.name }));
    if (b.logo_dark) brand.append(h("img", { class: "brand-logo dark", src: b.logo_dark, alt: b.name }));
    else brand.classList.add("logo-on-plate");
    brand.append(h("span", { class: "brand-sep" }), h("span", { class: "brand-app" }, "PDF Suite"));
  } else if (b.name && b.name !== "PDF Suite") {
    brand.append(h("span", { class: "brand-app" }, " · " + b.name));
  }
  if (b.name && b.name !== "PDF Suite") document.title = "PDF Suite · " + b.name;
  if (b.favicon) $("link[rel=icon]").href = b.favicon;
  if (b.footer) $(".foot").textContent = b.footer;
  BRAND = b;
  if (!S) route();
}
let BRAND = null;

// ------------------------------------------------------------------ estado / router
let S = null;          // estado de la herramienta actual
let carry = null;      // archivo resultante para encadenar herramientas

function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [path, q] = hash.split("?");
  document.querySelectorAll("#catnav a").forEach(a => a.classList.toggle("on", a.dataset.cat === new URLSearchParams(q || "").get("cat")));
  const t = TOOLS.find(t => t.id === path);
  if (t) renderTool(t); else renderHome(new URLSearchParams(q || "").get("cat"));
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

$("#catnav").append(...Object.entries(CATS).map(([k, c]) => h("a", { href: `#/?cat=${k}`, "data-cat": k }, c.name)));

// ------------------------------------------------------------------ home
function renderHome(cat) {
  S = null;
  const view = $("#view");
  view.innerHTML = "";
  const search = h("input", { class: "search", type: "search", placeholder: "Buscar herramienta…", "aria-label": "Buscar herramienta" });
  view.append(h("div", { class: "hero" },
    h("h1", {}, "Todas las herramientas PDF en un solo lugar"),
    h("p", {}, BRAND?.subtitle || "Une, divide, comprime, convierte, edita, firma y protege tus PDF. Todo se procesa en tu propio servidor."),
    search));
  const wrap = h("div");
  view.append(wrap);
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    wrap.innerHTML = "";
    for (const [k, c] of Object.entries(CATS)) {
      if (cat && cat !== k) continue;
      const list = TOOLS.filter(t => t.cat === k && (!q || (t.name + " " + t.desc).toLowerCase().includes(q)));
      if (!list.length) continue;
      wrap.append(h("h2", { class: "section-title" }, c.name),
        h("div", { class: "grid" }, list.map(t => h("a", { class: "tool-card", href: "#/" + t.id }, icon(t), h("h3", {}, t.name), h("p", {}, t.desc)))));
    }
    if (!wrap.children.length) wrap.append(h("p", { class: "status" }, "No hay herramientas que coincidan."));
  };
  search.oninput = draw;
  draw();
}

// ------------------------------------------------------------------ herramienta
function renderTool(t) {
  S = { tool: t, files: [], values: {}, editor: null, busy: false };
  for (const f of t.fields) if (f.value !== undefined) S.values[f.name] = f.value;
  if (carry && t.accept === PDF) { S.files = [carry]; carry = null; }
  draw();
}

function head(t) {
  return h("div", { class: "tool-head" },
    h("a", { class: "back", href: "#/" }, "← Todas las herramientas"),
    icon(t, 52), h("h1", {}, t.name), h("p", {}, t.desc));
}

function filePicker(t, onFiles, label) {
  const input = h("input", { type: "file", accept: t.accept, hidden: true, multiple: t.multi ? true : null, capture: t.capture ? "environment" : null });
  input.onchange = () => { onFiles([...input.files]); input.value = ""; };
  return { input, open: () => input.click(), label };
}

function addFiles(files) {
  const t = S.tool;
  const exts = t.accept.split(",").filter(x => x.startsWith("."));
  const ok = files.filter(f => !exts.length || t.accept.includes("image/*") && f.type.startsWith("image/") || exts.some(e => f.name.toLowerCase().endsWith(e)));
  if (ok.length < files.length) alert("Algunos archivos no tienen un formato válido para esta herramienta y se omitieron.");
  const big = ok.find(f => f.size > CONFIG.max_upload_mb * 1048576);
  if (big) { alert(`"${big.name}" supera el límite de ${CONFIG.max_upload_mb} MB.`); return; }
  S.files = t.multi ? S.files.concat(ok) : ok.slice(0, 1);
  if (t.max) S.files = S.files.slice(0, t.max);
  S.editor = null;
  draw();
}

function draw() {
  const t = S.tool, view = $("#view");
  view.innerHTML = "";
  view.append(head(t));
  if (S.result) return view.append(renderResult());
  if (!S.files.length && !t.optionalFile) return view.append(renderDrop());

  const left = h("div", { class: "panel" });
  const side = h("div", { class: "panel side" });
  view.append(h("div", { class: "workspace" }, left, side));

  if (t.editor === "organize") renderOrganize(left);
  else if (t.editor) renderPageEditor(left, side);
  else renderFileList(left);

  renderOptions(side);
}

function renderDrop() {
  const t = S.tool;
  const fp = filePicker(t, addFiles);
  const drop = h("div", { class: "drop", tabindex: 0, role: "button", onclick: fp.open, onkeydown: e => (e.key === "Enter" || e.key === " ") && fp.open() },
    fp.input,
    h("button", { class: "btn", type: "button" }, t.capture ? "Tomar foto / elegir imágenes" : t.multi ? "Seleccionar archivos" : "Seleccionar archivo"),
    h("p", {}, "o arrastra y suelta aquí · máx. " + CONFIG.max_upload_mb + " MB"));
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); };
  return drop;
}

function renderFileList(el) {
  const t = S.tool;
  el.append(h("h4", {}, t.multi ? `Archivos (${S.files.length})` + (t.id === "merge" ? " · arrastra para ordenar" : "") : "Archivo"));
  if (!S.files.length && t.optionalFile) el.append(h("p", { class: "hint" }, "Opcional: sube un archivo HTML o indica una URL a la derecha."));
  const ul = h("ul", { class: "files" });
  let dragIdx = null;
  S.files.forEach((f, i) => {
    const li = h("li", { draggable: t.multi ? "true" : null },
      t.multi ? h("span", { title: "Arrastrar", style: { cursor: "grab", color: "var(--muted)" } }, "⋮⋮") : null,
      h("span", { class: "name", title: f.name }, f.name),
      h("span", { class: "size" }, fmtSize(f.size)),
      t.multi && i > 0 ? h("button", { title: "Subir", onclick: () => { [S.files[i - 1], S.files[i]] = [S.files[i], S.files[i - 1]]; draw(); } }, "↑") : null,
      t.multi && i < S.files.length - 1 ? h("button", { title: "Bajar", onclick: () => { [S.files[i + 1], S.files[i]] = [S.files[i], S.files[i + 1]]; draw(); } }, "↓") : null,
      h("button", { title: "Quitar", onclick: () => { S.files.splice(i, 1); draw(); } }, "✕"));
    li.ondragstart = () => { dragIdx = i; li.classList.add("dragging"); };
    li.ondragend = () => li.classList.remove("dragging");
    li.ondragover = e => e.preventDefault();
    li.ondrop = e => { e.preventDefault(); if (dragIdx == null || dragIdx === i) return; const [m] = S.files.splice(dragIdx, 1); S.files.splice(i, 0, m); draw(); };
    ul.append(li);
  });
  el.append(ul);
  if (t.multi && (!t.max || S.files.length < t.max) || (!S.files.length && t.optionalFile)) {
    const fp = filePicker(t, addFiles);
    el.append(fp.input, h("button", { class: "btn ghost add-more", onclick: fp.open }, "+ Agregar archivos"));
  } else if (!t.multi) {
    const fp = filePicker(t, addFiles);
    el.append(fp.input, h("button", { class: "btn ghost add-more", onclick: fp.open }, "Cambiar archivo"));
  }
}

// ------------------------------------------------------------------ opciones
function renderOptions(side) {
  const t = S.tool;
  const v = S.values;
  const form = h("div");
  const redraw = () => { side.innerHTML = ""; renderOptions(side); };
  if (S.sideExtra) form.append(S.sideExtra());
  for (const f of t.fields) {
    if (f.type === "hidden") continue;
    if (f.show && !f.show(v)) continue;
    const id = "f_" + f.name;
    let input;
    switch (f.type) {
      case "radio":
        input = h("div", { class: "choices" }, f.options.map(([val, lbl, d]) =>
          h("label", {}, h("input", { type: "radio", name: id, value: val, checked: String(v[f.name]) === val, onchange: () => { v[f.name] = val; redraw(); } }),
            h("span", {}, lbl, d ? h("small", {}, d) : null))));
        break;
      case "select":
        input = h("select", { id, onchange: e => { v[f.name] = e.target.value; redraw(); } },
          f.options.map(([val, lbl]) => h("option", { value: val, selected: String(v[f.name]) === val }, lbl)));
        break;
      case "check":
        form.append(h("div", { class: "field" }, h("label", { class: "check" },
          h("input", { type: "checkbox", checked: !!v[f.name], onchange: e => { v[f.name] = e.target.checked; redraw(); } }), f.label)));
        continue;
      case "pos":
        input = h("div", { class: "posgrid" }, ["top-left", "top-center", "top-right", "middle-left", "center", "middle-right", "bottom-left", "bottom-center", "bottom-right"].map(p =>
          h("label", { title: p }, h("input", { type: "radio", name: id, checked: v[f.name] === p, onchange: () => v[f.name] = p }), h("span"))));
        break;
      case "range":
        const out = h("span", { class: "hint" }, " " + Math.round(v[f.name] * 100) + "%");
        input = h("div", {}, h("input", { type: "range", id, min: f.min, max: f.max, step: f.step, value: v[f.name], style: { width: "100%" },
          oninput: e => { v[f.name] = +e.target.value; out.textContent = " " + Math.round(v[f.name] * 100) + "%"; } }), out);
        break;
      case "file":
        input = h("input", { type: "file", id, accept: f.accept, onchange: e => v[f.name] = e.target.files[0] });
        break;
      case "textarea":
        input = h("textarea", { id, oninput: e => v[f.name] = e.target.value }, v[f.name] || "");
        break;
      default:
        input = h("input", { type: f.type, id, value: v[f.name] ?? "", min: f.min, max: f.max, placeholder: f.placeholder,
          oninput: e => v[f.name] = f.type === "number" ? +e.target.value : e.target.value });
    }
    form.append(h("div", { class: "field" }, h("label", { for: id }, f.label), input, f.hint ? h("div", { class: "hint" }, f.hint) : null));
  }
  const btn = h("button", { class: "btn big", style: { width: "100%", justifyContent: "center", marginTop: "6px" }, onclick: process }, S.tool.name);
  side.append(form, btn, h("div", { id: "procStatus" }));
}

// ------------------------------------------------------------------ envío
function validate() {
  const t = S.tool, v = S.values;
  if (t.optionalFile) { if (!S.files.length && !(v.url || "").trim()) return "Indica una URL o sube un archivo HTML."; }
  else if (!S.files.length) return "Selecciona un archivo.";
  if (t.min && S.files.length < t.min) return `Selecciona al menos ${t.min} archivos.`;
  for (const f of t.fields) if (f.required && !(f.show && !f.show(v)) && !String(v[f.name] ?? "").trim()) return `Completa: ${f.label}`;
  if (t.id === "protect" && v.password !== v.password2) return "Las contraseñas no coinciden.";
  if (t.id === "watermark" && v.kind === "image" && !v.image) return "Selecciona una imagen para la marca de agua.";
  if (S.validate) return S.validate();
  return null;
}

function process() {
  const err = validate();
  const st = $("#procStatus");
  if (err) { st.innerHTML = ""; st.append(h("div", { class: "error" }, err)); return; }
  const t = S.tool;
  const fd = new FormData();
  const fileField = t.multi ? "files" : "file";
  S.files.forEach(f => fd.append(fileField, f, f.name));
  for (const f of t.fields) {
    if (f.local || (f.show && !f.show(S.values))) continue;
    const val = S.values[f.name];
    if (val === undefined || val === null || val === "") continue;
    if (f.type === "file") fd.append(f.name, val, val.name);
    else fd.append(f.name, typeof val === "boolean" ? String(val) : val);
  }
  for (const f of t.fields) if (f.type === "check" && S.values[f.name] === undefined) fd.append(f.name, "false");
  if (S.extraForm) S.extraForm(fd);

  const bar = h("div", { class: "progress" }, h("div"));
  const msg = h("div", { class: "status" }, "Subiendo…");
  st.innerHTML = "";
  st.append(bar, msg);
  document.querySelectorAll(".side .btn").forEach(b => b.disabled = true);

  const xhr = new XMLHttpRequest();
  xhr.open("POST", "api/" + t.endpoint);
  xhr.responseType = "blob";
  xhr.upload.onprogress = e => { if (e.lengthComputable) bar.firstChild.style.width = (e.loaded / e.total * 100).toFixed(0) + "%"; };
  xhr.upload.onload = () => { bar.classList.add("indet"); msg.textContent = "Procesando… esto puede tardar según el tamaño del archivo."; };
  xhr.onerror = () => fail("Error de red. Revisa tu conexión.");
  xhr.ontimeout = () => fail("El servidor tardó demasiado en responder.");
  xhr.onload = async () => {
    if (xhr.status !== 200) {
      let m = `Error ${xhr.status}`;
      try { m = JSON.parse(await xhr.response.text()).detail || m; } catch {}
      if (xhr.status === 413) m = `Archivo demasiado grande (máx. ${CONFIG.max_upload_mb} MB).`;
      return fail(m);
    }
    const cd = xhr.getResponseHeader("Content-Disposition") || "";
    let name = "resultado";
    const m1 = cd.match(/filename\*=utf-8''([^;]+)/i), m2 = cd.match(/filename="?([^";]+)"?/i);
    if (m1) name = decodeURIComponent(m1[1]); else if (m2) name = m2[1];
    S.result = { blob: xhr.response, name, url: URL.createObjectURL(xhr.response),
      before: +xhr.getResponseHeader("X-Size-Before") || 0, after: +xhr.getResponseHeader("X-Size-After") || 0,
      changes: xhr.getResponseHeader("X-Changes"), redactions: xhr.getResponseHeader("X-Redactions") };
    draw();
    download();
  };
  xhr.send(fd);

  function fail(m) {
    st.innerHTML = "";
    st.append(h("div", { class: "error" }, m));
    document.querySelectorAll(".side .btn").forEach(b => b.disabled = false);
  }
}

function download() {
  const a = h("a", { href: S.result.url, download: S.result.name });
  document.body.append(a); a.click(); a.remove();
}

function renderResult() {
  const r = S.result;
  const stats = h("div", { class: "stats" });
  if (r.before && r.after) {
    const pct = Math.max(0, Math.round((1 - r.after / r.before) * 100));
    stats.innerHTML = `${fmtSize(r.before)} → ${fmtSize(r.after)} · <b>${pct}% menos</b>`;
  } else if (r.changes != null) stats.textContent = `Se detectaron ${r.changes} diferencias (rojo: eliminado, verde: agregado).`;
  else if (r.redactions != null) stats.textContent = `${r.redactions} elementos censurados de forma permanente.`;
  else stats.textContent = `${r.name} · ${fmtSize(r.blob.size)}`;

  const isPdf = r.name.toLowerCase().endsWith(".pdf");
  const chain = isPdf ? h("select", { class: "btn ghost", onchange: e => {
    if (!e.target.value) return;
    carry = new File([r.blob], r.name, { type: "application/pdf" });
    location.hash = "#/" + e.target.value;
  } }, h("option", { value: "" }, "Continuar con otra herramienta…"), CHAINABLE.filter(x => x.id !== S.tool.id).map(x => h("option", { value: x.id }, x.name))) : null;

  return h("div", { class: "panel done" },
    h("h2", {}, "¡Listo!"), stats,
    h("a", { class: "btn big", href: r.url, download: r.name }, "⬇ Descargar " + (r.name.endsWith(".zip") ? "ZIP" : "archivo")),
    isPdf ? h("div", { class: "actions" }, h("a", { class: "btn ghost", href: r.url, target: "_blank", rel: "noopener" }, "Ver en el navegador")) : null,
    h("div", { class: "actions" },
      h("button", { class: "btn ghost", onclick: () => { URL.revokeObjectURL(r.url); renderTool(S.tool); } }, "↺ Empezar de nuevo"),
      chain));
}

// ------------------------------------------------------------------ previsualización
const previewCache = new Map();
async function getPreview(file, width) {
  const key = file.name + file.size + file.lastModified + ":" + width;
  if (previewCache.has(key)) return previewCache.get(key);
  const fd = new FormData();
  fd.append("file", file, file.name);
  fd.append("width", width);
  const r = await fetch("api/preview", { method: "POST", body: fd });
  const j = await r.json();
  if (!r.ok) throw new Error(j.detail || "No se pudo previsualizar.");
  previewCache.clear();
  previewCache.set(key, j);
  return j;
}

function loading(el, text = "Cargando páginas…") {
  el.innerHTML = "";
  el.append(h("div", { class: "progress indet" }, h("div")), h("div", { class: "status" }, text));
}

// ------------------------------------------------------------------ organizar
async function renderOrganize(el) {
  if (!S.editor) {
    loading(el);
    try {
      const p = await getPreview(S.files[0], 220);
      S.editor = { prev: p, order: p.pages.map((_, i) => ({ src: i, rotate: 0 })) };
      if (p.count > p.pages.length) alert("Documento muy grande: solo se muestran las primeras " + p.pages.length + " páginas.");
    } catch (e) { el.innerHTML = ""; el.append(h("div", { class: "error" }, e.message)); return; }
  }
  const E = S.editor;
  S.extraForm = fd => fd.append("order", JSON.stringify(E.order));
  S.validate = () => E.order.length ? null : "El documento no tiene páginas.";
  el.innerHTML = "";
  const redraw = () => renderOrganize(el);
  el.append(h("div", { class: "toolbar" },
    h("b", { style: { marginRight: "auto" } }, `${E.order.length} páginas`),
    h("button", { class: "btn ghost small", onclick: () => { E.order.reverse(); redraw(); } }, "⇅ Invertir orden"),
    h("button", { class: "btn ghost small", onclick: () => { E.order.push({ src: -1, rotate: 0 }); redraw(); } }, "+ Página en blanco"),
    h("button", { class: "btn ghost small", onclick: () => { E.order = E.prev.pages.map((_, i) => ({ src: i, rotate: 0 })); redraw(); } }, "Restablecer")));
  const grid = h("div", { class: "thumbs" });
  let dragIdx = null;
  E.order.forEach((it, i) => {
    const pg = it.src >= 0 ? E.prev.pages[it.src] : null;
    const imgBox = h("div", { class: "img" }, pg ? h("img", { src: pg.img, alt: "Página " + (it.src + 1), style: { transform: `rotate(${it.rotate}deg)` } }) : h("div", { class: "blank", style: { transform: `rotate(${it.rotate}deg)` } }));
    const card = h("div", { class: "thumb", draggable: "true", tabindex: 0 },
      h("div", { class: "ops" },
        h("button", { title: "Rotar", onclick: () => { it.rotate = (it.rotate + 90) % 360; redraw(); } }, "↻"),
        h("button", { title: "Duplicar", onclick: () => { E.order.splice(i + 1, 0, { ...it }); redraw(); } }, "⧉"),
        h("button", { title: "Insertar en blanco después", onclick: () => { E.order.splice(i + 1, 0, { src: -1, rotate: 0 }); redraw(); } }, "+"),
        h("button", { title: "Eliminar", onclick: () => { E.order.splice(i, 1); redraw(); } }, "✕")),
      imgBox,
      h("div", { class: "num" }, `${i + 1}` + (it.src >= 0 ? ` · orig. ${it.src + 1}` : " · en blanco")),
      h("div", { class: "row", style: { justifyContent: "center", marginTop: "4px" } },
        i > 0 ? h("button", { class: "btn ghost small", title: "Mover antes", onclick: () => { [E.order[i - 1], E.order[i]] = [E.order[i], E.order[i - 1]]; redraw(); } }, "←") : null,
        i < E.order.length - 1 ? h("button", { class: "btn ghost small", title: "Mover después", onclick: () => { [E.order[i + 1], E.order[i]] = [E.order[i], E.order[i + 1]]; redraw(); } }, "→") : null));
    card.ondragstart = e => { dragIdx = i; card.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
    card.ondragend = () => card.classList.remove("dragging");
    card.ondragover = e => { e.preventDefault(); card.classList.add("drop-target"); };
    card.ondragleave = () => card.classList.remove("drop-target");
    card.ondrop = e => { e.preventDefault(); if (dragIdx == null || dragIdx === i) return redraw(); const [m] = E.order.splice(dragIdx, 1); E.order.splice(i, 0, m); redraw(); };
    grid.append(card);
  });
  el.append(grid);
}

// ------------------------------------------------------------------ editor de páginas (firmar / editar / censurar)
const EDIT_MODES = {
  sign:   [["select", "↖ Mover"], ["sig", "✍ Colocar firma"]],
  edit:   [["select", "↖ Mover"], ["text", "T Texto"], ["image", "🖼 Imagen"], ["rect", "▭ Tapar (blanco)"], ["highlight", "▬ Resaltar"], ["outline", "□ Recuadro"]],
  redact: [["select", "↖ Mover"], ["redact", "■ Marcar área"]],
};

async function renderPageEditor(el, side) {
  const kind = S.tool.editor;
  if (!S.editor) {
    loading(el);
    try {
      const p = await getPreview(S.files[0], 900);
      S.editor = { prev: p, items: [], mode: kind === "sign" ? "sig" : kind === "redact" ? "redact" : "text", sel: null,
        text: { size: 14, color: "#000000", font: "sans", bold: false }, images: [], pendingImg: null,
        sig: null, allPages: false, terms: "", patterns: [], fill: "#000000" };
    } catch (e) { el.innerHTML = ""; el.append(h("div", { class: "error" }, e.message)); return; }
    side.innerHTML = ""; renderOptions(side);
  }
  const E = S.editor;
  configureEditorForm(kind, side);
  el.innerHTML = "";

  const imgPicker = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    E.images.push(f); E.pendingImg = { idx: E.images.length - 1, url: URL.createObjectURL(f), ratio: await imgRatio(f) };
    E.mode = "image"; drawToolbar();
  } });
  const tb = h("div", { class: "toolbar" });
  const drawToolbar = () => {
    tb.innerHTML = "";
    for (const [m, label] of EDIT_MODES[kind]) {
      tb.append(h("button", { class: "btn ghost small" + (E.mode === m ? " on" : ""), onclick: () => {
        if (m === "image") return imgPicker.click();
        if (m === "sig" && !E.sig) return openSignature(() => { E.mode = "sig"; drawToolbar(); side.innerHTML = ""; renderOptions(side); });
        E.mode = m; drawToolbar();
      } }, label));
    }
    if (kind === "edit" && (E.mode === "text" || selItem()?.type === "text")) {
      const tgt = () => selItem()?.type === "text" ? selItem() : E.text;
      const upd = (k, v) => { E.text[k] = v; const s = selItem(); if (s?.type === "text") { s[k] = v; drawItems(); } };
      tb.append(
        h("select", { class: "btn ghost small", onchange: e => upd("font", e.target.value) }, [["sans", "Sans"], ["serif", "Serif"], ["mono", "Mono"]].map(([v, l]) => h("option", { value: v, selected: tgt().font === v }, l))),
        h("input", { type: "number", class: "btn ghost small", style: { width: "64px" }, min: 6, max: 96, value: tgt().size, title: "Tamaño", oninput: e => upd("size", +e.target.value || 12) }),
        h("input", { type: "color", value: tgt().color, title: "Color", oninput: e => upd("color", e.target.value) }),
        h("button", { class: "btn ghost small" + (tgt().bold ? " on" : ""), title: "Negrita", onclick: () => { upd("bold", !tgt().bold); drawToolbar(); } }, "B"));
    }
    tb.append(h("span", { class: "hint", style: { marginLeft: "auto" } }, hintFor(E.mode)));
  };
  drawToolbar();
  el.append(imgPicker, tb);

  const pages = h("div", { class: "pages" });
  el.append(pages);
  const pgEls = E.prev.pages.map((p, i) => {
    const pg = h("div", { class: "pg", style: { width: "min(100%, 820px)", aspectRatio: `${p.w} / ${p.h}`, containerType: "inline-size" } },
      h("img", { src: p.img, alt: "Página " + (i + 1) }), h("span", { class: "lbl" }, "Página " + (i + 1)));
    pg.dataset.i = i;
    pg.addEventListener("pointerdown", e => onPagePointer(e, pg, i));
    pages.append(h("div", { style: { position: "relative", width: "100%", display: "flex", justifyContent: "center", paddingTop: "18px" } }, pg));
    return pg;
  });

  function selItem() { return E.items.find(x => x.id === E.sel); }
  function hintFor(m) {
    return { select: "Arrastra para mover, esquina para redimensionar", text: "Haz clic donde quieras escribir", image: "Haz clic para colocar la imagen",
      sig: "Haz clic donde quieras firmar", rect: "Arrastra para tapar un área", highlight: "Arrastra para resaltar", outline: "Arrastra para dibujar un recuadro",
      redact: "Arrastra sobre lo que quieras ocultar" }[m] || "";
  }

  function drawItems() {
    pgEls.forEach(pg => pg.querySelectorAll(".item").forEach(n => n.remove()));
    for (const it of E.items) {
      const pg = pgEls[it.page];
      const pw = E.prev.pages[it.page].w;
      const node = h("div", { class: "item " + it.type + (E.sel === it.id ? " sel" : ""),
        style: { left: it.x * 100 + "%", top: it.y * 100 + "%", width: it.type === "text" ? null : it.w * 100 + "%", height: it.type === "text" ? null : it.h * 100 + "%" } });
      if (it.type === "text") {
        Object.assign(node.style, { fontSize: `calc(${it.size / pw * 100}cqw)`, color: it.color, fontWeight: it.bold ? "700" : "400",
          fontFamily: { sans: "Helvetica, Arial, sans-serif", serif: "'Times New Roman', serif", mono: "'Courier New', monospace" }[it.font] });
        node.textContent = it.text;
        node.ondblclick = () => editText(node, it);
      } else if (it.type === "sig") node.append(h("img", { src: E.sig.url }));
      else if (it.type === "image") node.append(h("img", { src: E.imgUrls?.[it.img] || "" }));
      else if (it.type === "redact") node.style.background = hexA(E.fill, .8);
      node.append(h("button", { class: "x", title: "Eliminar", onpointerdown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); E.items = E.items.filter(x => x !== it); E.sel = null; drawItems(); } }, "✕"));
      if (it.type !== "text") node.append(h("div", { class: "rs", "data-rs": 1 }));
      node.dataset.id = it.id;
      pg.append(node);
      if (it._edit) { delete it._edit; setTimeout(() => editText(node, it), 0); }
    }
    drawToolbar();
    if (kind === "sign") { side.innerHTML = ""; renderOptions(side); }
  }
  S.redrawItems = drawItems;

  function editText(node, it) {
    node.contentEditable = "true";
    node.style.cursor = "text";
    node.focus();
    const range = document.createRange(); range.selectNodeContents(node);
    const s = getSelection(); s.removeAllRanges(); s.addRange(range);
    node.onblur = () => {
      it.text = node.innerText.replace(/\n$/, "");
      node.contentEditable = "false";
      if (!it.text.trim()) E.items = E.items.filter(x => x !== it);
      drawItems();
    };
    node.onkeydown = e => { if (e.key === "Escape") node.blur(); };
  }

  let uid = 1;
  function onPagePointer(e, pg, page) {
    const box = pg.getBoundingClientRect();
    const fx = (e.clientX - box.left) / box.width, fy = (e.clientY - box.top) / box.height;
    const itemNode = e.target.closest(".item");
    if (itemNode && itemNode.isContentEditable) return;
    if (itemNode) {
      e.preventDefault();
      const it = E.items.find(x => String(x.id) === itemNode.dataset.id);
      E.sel = it.id;
      const resize = e.target.dataset.rs;
      const start = { x: e.clientX, y: e.clientY, ix: it.x, iy: it.y, iw: it.w, ih: it.h };
      let moved = false;
      const move = ev => {
        moved = true;
        const dx = (ev.clientX - start.x) / box.width, dy = (ev.clientY - start.y) / box.height;
        if (resize) {
          it.w = Math.max(0.02, start.iw + dx);
          it.h = it.keepRatio ? it.w * start.ih / start.iw : Math.max(0.01, start.ih + dy);
        } else { it.x = clamp(start.ix + dx, 0, 0.98); it.y = clamp(start.iy + dy, 0, 0.98); }
        itemNode.style.left = it.x * 100 + "%"; itemNode.style.top = it.y * 100 + "%";
        if (it.type !== "text") { itemNode.style.width = it.w * 100 + "%"; itemNode.style.height = it.h * 100 + "%"; }
      };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); if (moved) drawItems(); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
      pgEls.forEach(p => p.querySelectorAll(".item").forEach(n => n.classList.toggle("sel", n === itemNode)));
      drawToolbar();
      return;
    }
    E.sel = null;
    const m = E.mode;
    const ratio = E.prev.pages[page].w / E.prev.pages[page].h;
    if (m === "text") {
      E.items.push({ id: uid++, type: "text", page, x: fx, y: fy - 0.01, text: "", ...E.text, _edit: true });
      drawItems();
    } else if (m === "sig" && E.sig) {
      const w = 0.25, hgt = w * ratio / E.sig.ratio;
      const it = { id: uid++, type: "sig", page, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - hgt / 2, 0, 1 - hgt), w, h: hgt, keepRatio: true };
      E.items.push(it); E.sel = it.id; drawItems();
    } else if (m === "image" && E.pendingImg) {
      E.imgUrls = E.imgUrls || []; E.imgUrls[E.pendingImg.idx] = E.pendingImg.url;
      const w = 0.3, hgt = w * ratio / E.pendingImg.ratio;
      const it = { id: uid++, type: "image", img: E.pendingImg.idx, page, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - hgt / 2, 0, 1 - hgt), w, h: hgt, keepRatio: true };
      E.items.push(it); E.sel = it.id; E.mode = "select"; drawItems();
    } else if (["rect", "highlight", "outline", "redact"].includes(m)) {
      e.preventDefault();
      const it = { id: uid++, type: m, page, x: fx, y: fy, w: 0, h: 0, fill: m === "highlight" ? "#ffeb3b" : "#ffffff" };
      E.items.push(it);
      const ghost = h("div", { class: "item " + m, style: { left: fx * 100 + "%", top: fy * 100 + "%" } });
      if (m === "redact") ghost.style.background = hexA(E.fill, .8);
      pg.append(ghost);
      const move = ev => {
        const cx = clamp((ev.clientX - box.left) / box.width, 0, 1), cy = clamp((ev.clientY - box.top) / box.height, 0, 1);
        it.x = Math.min(fx, cx); it.y = Math.min(fy, cy); it.w = Math.abs(cx - fx); it.h = Math.abs(cy - fy);
        Object.assign(ghost.style, { left: it.x * 100 + "%", top: it.y * 100 + "%", width: it.w * 100 + "%", height: it.h * 100 + "%" });
      };
      const up = () => {
        removeEventListener("pointermove", move); removeEventListener("pointerup", up);
        if (it.w < 0.005 || it.h < 0.004) E.items = E.items.filter(x => x !== it);
        drawItems();
      };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    } else drawItems();
  }
  drawItems();
}

function configureEditorForm(kind, side) {
  const E = S.editor;
  S.validate = null;
  if (kind === "sign") {
    S.sideExtra = () => h("div", { class: "field" },
      h("label", {}, "Tu firma"),
      E.sig ? h("img", { class: "sig-preview", src: E.sig.url, alt: "Firma" }) : h("p", { class: "hint" }, "Aún no has creado una firma."),
      h("div", { class: "row" }, h("button", { class: "btn ghost small", onclick: () => openSignature(() => { E.mode = "sig"; side.innerHTML = ""; renderOptions(side); S.redrawItems?.(); }) }, E.sig ? "Cambiar firma" : "Crear firma")),
      h("label", { class: "check", style: { marginTop: "12px" } }, h("input", { type: "checkbox", checked: E.allPages, onchange: e => E.allPages = e.target.checked }), "Repetir en todas las páginas"),
      h("p", { class: "hint" }, `Firmas colocadas: ${E.items.length}. Haz clic en el documento para colocar la firma; arrástrala para moverla.`));
    S.validate = () => !E.sig ? "Crea tu firma primero." : !E.items.length ? "Haz clic en el documento para colocar la firma." : null;
    S.extraForm = fd => {
      fd.append("signature", E.sig.blob, "firma.png");
      fd.append("placements", JSON.stringify(E.items.map(it => ({ page: it.page, x: it.x, y: it.y, w: it.w, h: it.h, all: E.allPages }))));
    };
  } else if (kind === "edit") {
    S.sideExtra = () => h("div", { class: "field" }, h("label", {}, "Cambios"),
      h("p", { class: "hint" }, "Usa la barra de herramientas sobre el documento. Doble clic en un texto para modificarlo. Tapar (blanco) cubre contenido existente para reemplazarlo con texto nuevo."));
    S.validate = () => E.items.length ? null : "Agrega al menos un cambio.";
    S.extraForm = fd => {
      fd.append("items", JSON.stringify(E.items.map(({ id, keepRatio, ...r }) => r)));
      E.images.forEach((f, i) => fd.append("images", f, f.name || `img${i}.png`));
    };
  } else if (kind === "redact") {
    S.sideExtra = () => h("div", {},
      h("div", { class: "field" }, h("label", {}, "Buscar y censurar texto"),
        h("textarea", { placeholder: "Una palabra o frase por línea", oninput: e => E.terms = e.target.value }, E.terms)),
      h("div", { class: "field" }, h("label", {}, "Detectar automáticamente"),
        ...[["email", "Correos electrónicos"], ["phone", "Teléfonos"], ["id", "Cédulas / identificaciones"], ["card", "Tarjetas de crédito"], ["iban", "Cuentas IBAN"]].map(([k, l]) =>
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: E.patterns.includes(k), onchange: e => { E.patterns = e.target.checked ? [...E.patterns, k] : E.patterns.filter(x => x !== k); } }), l))),
      h("div", { class: "field" }, h("label", {}, "Color del bloque"),
        h("input", { type: "color", value: E.fill, oninput: e => { E.fill = e.target.value; S.redrawItems?.(); } })),
      h("p", { class: "hint" }, `Áreas marcadas: ${E.items.length}. La censura elimina el contenido de forma irreversible.`));
    S.validate = () => (E.items.length || E.terms.trim() || E.patterns.length) ? null : "Marca áreas o indica texto a censurar.";
    S.extraForm = fd => {
      fd.append("terms", E.terms); fd.append("patterns", E.patterns.join(",")); fd.append("color", E.fill);
      fd.append("areas", JSON.stringify(E.items.map(it => ({ page: it.page, x: it.x, y: it.y, w: it.w, h: it.h }))));
    };
  }
  side.innerHTML = ""; renderOptions(side);
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function imgRatio(file) {
  return new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth / i.naturalHeight || 1); i.onerror = () => res(1); i.src = URL.createObjectURL(file); });
}

// ------------------------------------------------------------------ modal de firma
const SIG_FONTS = ["'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', cursive", "'Brush Script MT', 'URW Chancery L', cursive", "italic 400 1em Georgia, serif", "'Lucida Handwriting', 'Comic Sans MS', cursive"];
function openSignature(done) {
  const modal = $("#sigModal"), pad = $("#sigPad"), ctx = pad.getContext("2d");
  let tab = "draw", drawn = false, fontIdx = 0, upFile = null;
  modal.hidden = false;
  const clear = () => { ctx.clearRect(0, 0, pad.width, pad.height); drawn = false; };
  clear();
  ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round";
  let last = null;
  pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); last = pos(e); ctx.strokeStyle = $("#sigColor").value; };
  pad.onpointermove = e => { if (!last) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; drawn = true; };
  pad.onpointerup = pad.onpointercancel = () => last = null;
  function pos(e) { const r = pad.getBoundingClientRect(); return { x: (e.clientX - r.left) * pad.width / r.width, y: (e.clientY - r.top) * pad.height / r.height }; }
  $("#sigClear").onclick = clear;

  const fonts = $("#sigFonts");
  const drawFonts = () => {
    const txt = $("#sigText").value || "Tu nombre";
    fonts.innerHTML = "";
    SIG_FONTS.forEach((f, i) => fonts.append(h("label", { style: { font: f.startsWith("italic") ? f.replace("1em", "30px") : `30px ${f}` } },
      h("input", { type: "radio", name: "sf", checked: i === fontIdx, onchange: () => fontIdx = i }), txt)));
  };
  $("#sigText").oninput = drawFonts;
  drawFonts();
  $("#sigFile").onchange = e => upFile = e.target.files[0];

  document.querySelectorAll("#sigTabs button").forEach(b => b.onclick = () => {
    tab = b.dataset.t;
    document.querySelectorAll("#sigTabs button").forEach(x => x.classList.toggle("on", x === b));
    modal.querySelectorAll("[data-p]").forEach(p => p.hidden = p.dataset.p !== tab);
  });
  const close = () => { modal.hidden = true; };
  $("#sigCancel").onclick = close;
  $("#sigOk").onclick = async () => {
    let canvas;
    if (tab === "draw") {
      if (!drawn) return alert("Dibuja tu firma.");
      canvas = trim(pad);
    } else if (tab === "type") {
      const txt = $("#sigText").value.trim();
      if (!txt) return alert("Escribe tu nombre.");
      canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 300;
      const c = canvas.getContext("2d");
      const f = SIG_FONTS[fontIdx];
      c.font = f.startsWith("italic") ? f.replace("1em", "130px") : `130px ${f}`;
      c.fillStyle = $("#sigColor").value; c.textBaseline = "middle";
      c.fillText(txt, 20, 150);
      canvas = trim(canvas);
    } else {
      if (!upFile) return alert("Selecciona una imagen.");
      const blob = upFile;
      S.editor.sig = { blob, url: URL.createObjectURL(blob), ratio: await imgRatio(blob) };
      close(); return done();
    }
    canvas.toBlob(blob => {
      S.editor.sig = { blob, url: URL.createObjectURL(blob), ratio: canvas.width / canvas.height };
      close(); done();
    }, "image/png");
  };
}

function trim(src) {
  const c = src.getContext("2d"), { width: w, height: hh } = src;
  const d = c.getImageData(0, 0, w, hh).data;
  let x0 = w, y0 = hh, x1 = 0, y1 = 0;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 10) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 <= x0) return src;
  const pad = 6, out = document.createElement("canvas");
  out.width = x1 - x0 + pad * 2; out.height = y1 - y0 + pad * 2;
  out.getContext("2d").drawImage(src, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

route();

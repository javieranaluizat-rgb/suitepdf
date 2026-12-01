"""PDF Suite - herramientas PDF autoalojadas (backend FastAPI)."""
from __future__ import annotations

import base64
import difflib
import io
import ipaddress
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from urllib.parse import urlparse

try:
    import pymupdf as fitz
except ImportError:  # versiones antiguas
    import fitz
import pikepdf
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageChops, ImageOps
from starlette.background import BackgroundTask

try:  # soporte de fotos HEIC/HEIF (iPhone)
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:  # pragma: no cover
    pass

log = logging.getLogger("pdfsuite")
logging.basicConfig(level=logging.INFO)

TMP_ROOT = Path(os.environ.get("TMP_DIR", "/tmp/pdfsuite"))
TMP_ROOT.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "200"))
CMD_TIMEOUT = int(os.environ.get("CMD_TIMEOUT", "600"))
OCR_LANGS_DEFAULT = os.environ.get("OCR_LANGS", "spa+eng")
ALLOW_PRIVATE_URLS = os.environ.get("ALLOW_PRIVATE_URLS", "false").lower() == "true"
CHROMIUM_BIN = os.environ.get("CHROMIUM_BIN", "chromium")
HTML_IGNORE_CERT_ERRORS = os.environ.get("HTML_IGNORE_CERT_ERRORS", "false").lower() == "true"
STATIC_DIR = Path(__file__).parent / "static"
BRANDING_DIR = Path(os.environ.get("BRANDING_DIR", "/app/branding"))
BRAND = {
    "name": os.environ.get("BRAND_NAME", "PDF Suite"),
    "subtitle": os.environ.get("BRAND_SUBTITLE", ""),
    "color": os.environ.get("BRAND_COLOR", ""),
    "footer": os.environ.get("BRAND_FOOTER", ""),
}

app = FastAPI(title="PDF Suite", docs_url=None, redoc_url=None, openapi_url=None)

PDF_EXT = {".pdf"}
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".gif", ".tif", ".tiff", ".webp", ".heic", ".heif"}
OFFICE_EXT = {".doc", ".docx", ".odt", ".rtf", ".txt", ".xls", ".xlsx", ".ods", ".csv",
              ".ppt", ".pptx", ".odp", ".pps", ".ppsx"}
HTML_EXT = {".html", ".htm"}


# --------------------------------------------------------------------------- utils
class ToolError(Exception):
    pass


def new_workdir() -> Path:
    return Path(tempfile.mkdtemp(dir=TMP_ROOT))


def cleanup(path: Path) -> None:
    shutil.rmtree(path, ignore_errors=True)


def safe_name(name: str | None, default: str = "archivo") -> str:
    name = Path(name or default).name
    name = re.sub(r"[^\w.\- ()áéíóúÁÉÍÓÚñÑüÜ]", "_", name).strip() or default
    return name[:150]


def stem(name: str) -> str:
    return Path(name).stem or "documento"


def save_uploads(files: list[UploadFile], wd: Path, allowed: set[str]) -> list[tuple[Path, str]]:
    if not files:
        raise ToolError("No se recibió ningún archivo.")
    out = []
    limit = MAX_UPLOAD_MB * 1024 * 1024
    for i, f in enumerate(files):
        original = safe_name(f.filename)
        ext = Path(original).suffix.lower()
        if allowed and ext not in allowed:
            raise ToolError(f"Formato no soportado: {original}")
        dest = wd / f"in_{i:03d}{ext}"
        size = 0
        with dest.open("wb") as fh:
            while chunk := f.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise ToolError(f"El archivo supera el límite de {MAX_UPLOAD_MB} MB.")
                fh.write(chunk)
        out.append((dest, original))
    return out


def run(cmd: list[str], timeout: int = CMD_TIMEOUT, **kw) -> subprocess.CompletedProcess:
    log.info("run: %s", " ".join(cmd[:6]))
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, **kw)
    except subprocess.TimeoutExpired:
        raise ToolError("La operación tardó demasiado y fue cancelada.")
    if p.returncode != 0:
        log.warning("cmd failed (%s): %s", p.returncode, p.stderr.decode(errors="ignore")[-2000:])
    return p


def parse_ranges(spec: str | None, total: int) -> list[int]:
    """'1-3,5,8-' -> índices 0-based. Vacío = todas."""
    if not spec or not spec.strip():
        return list(range(total))
    pages: list[int] = []
    for part in re.split(r"[,;\s]+", spec.strip()):
        if not part:
            continue
        m = re.fullmatch(r"(\d*)\s*-\s*(\d*)", part)
        if m:
            a = int(m.group(1)) if m.group(1) else 1
            b = int(m.group(2)) if m.group(2) else total
        elif part.isdigit():
            a = b = int(part)
        else:
            raise ToolError(f"Rango de páginas inválido: '{part}'")
        if a < 1 or b > total or a > b:
            raise ToolError(f"Rango fuera de límites: '{part}' (el documento tiene {total} páginas)")
        pages.extend(range(a - 1, b))
    return pages


def parse_groups(spec: str, total: int) -> list[list[int]]:
    groups = []
    for part in re.split(r"[;,]+", spec.strip()):
        if part.strip():
            groups.append(parse_ranges(part, total))
    if not groups:
        raise ToolError("Indica al menos un rango.")
    return groups


def open_fitz(path: Path, password: str | None = None) -> fitz.Document:
    try:
        doc = fitz.open(path)
    except Exception:
        raise ToolError("No se pudo abrir el PDF (¿archivo dañado?). Prueba 'Reparar PDF'.")
    if doc.needs_pass:
        if not password or not doc.authenticate(password):
            raise ToolError("El PDF está protegido con contraseña. Usa 'Desbloquear PDF' primero.")
    return doc


def normalize_rotation(doc: fitz.Document) -> None:
    """Quita /Rotate manteniendo el aspecto, para trabajar en coordenadas visibles."""
    for page in doc:
        if page.rotation:
            page.remove_rotation()


def save_fitz(doc: fitz.Document, path: Path) -> None:
    doc.save(path, garbage=3, deflate=True)
    doc.close()


def zip_files(files: list[tuple[Path, str]], dest: Path) -> Path:
    used = set()
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for p, name in files:
            n, k = name, 1
            while n in used:
                n = f"{stem(name)}_{k}{Path(name).suffix}"
                k += 1
            used.add(n)
            z.write(p, n)
    return dest


def respond(path: Path, filename: str, wd: Path, headers: dict | None = None) -> FileResponse:
    return FileResponse(path, filename=filename, headers=headers or {},
                        background=BackgroundTask(cleanup, wd))


def output_many(files: list[tuple[Path, str]], wd: Path, zipname: str) -> FileResponse:
    if len(files) == 1:
        return respond(files[0][0], files[0][1], wd)
    return respond(zip_files(files, wd / "out.zip"), zipname, wd)


def hex_to_rgb(color: str) -> tuple[float, float, float]:
    color = (color or "#000000").lstrip("#")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", color):
        color = "000000"
    return tuple(int(color[i:i + 2], 16) / 255 for i in (0, 2, 4))


def parse_json(value: str | None, default):
    if not value:
        return default
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        raise ToolError("Datos de edición inválidos.")


def tool(fn):
    """Envuelve el endpoint: crea carpeta temporal y traduce errores."""
    import functools

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        wd = new_workdir()
        try:
            return fn(wd, *args, **kwargs)
        except ToolError as e:
            cleanup(wd)
            raise HTTPException(400, str(e))
        except HTTPException:
            cleanup(wd)
            raise
        except Exception as e:  # noqa: BLE001
            cleanup(wd)
            log.exception("error en %s", fn.__name__)
            raise HTTPException(500, f"Error procesando el archivo: {e.__class__.__name__}")
    # FastAPI inspecciona la firma: quitamos el primer parámetro (wd)
    import inspect
    sig = inspect.signature(fn)
    params = list(sig.parameters.values())[1:]
    wrapper.__signature__ = sig.replace(parameters=params)
    return wrapper


def stale_cleaner():
    while True:
        cutoff = time.time() - 3600
        for d in TMP_ROOT.iterdir():
            try:
                if d.stat().st_mtime < cutoff:
                    shutil.rmtree(d, ignore_errors=True) if d.is_dir() else d.unlink()
            except FileNotFoundError:
                pass
        time.sleep(600)


threading.Thread(target=stale_cleaner, daemon=True).start()


# --------------------------------------------------------------------------- info
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/config")
def config():
    def find(base):
        for ext in ("svg", "png", "webp", "jpg"):
            f = BRANDING_DIR / f"{base}.{ext}"
            if f.is_file():
                return f"branding/{f.name}?v={int(f.stat().st_mtime)}"
        return None
    color = BRAND["color"] if re.fullmatch(r"#[0-9a-fA-F]{6}", BRAND["color"] or "") else None
    return {"max_upload_mb": MAX_UPLOAD_MB, "ocr_langs": OCR_LANGS_DEFAULT,
            "brand": {**BRAND, "color": color, "logo": find("logo"),
                      "logo_dark": find("logo-dark"), "favicon": find("favicon")}}


@app.post("/api/preview")
@tool
def preview(wd: Path, file: UploadFile = File(...), width: int = Form(220),
            password: str = Form("")):
    [(src, _)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src, password)
    width = max(80, min(width, 1400))
    pages = []
    for i, page in enumerate(doc):
        if i >= 500:
            break
        r = page.rect
        zoom = width / r.width
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        img = base64.b64encode(pix.tobytes("jpeg", jpg_quality=70)).decode()
        pages.append({"w": r.width, "h": r.height, "img": "data:image/jpeg;base64," + img})
    total = doc.page_count
    doc.close()
    cleanup(wd)
    return {"count": total, "pages": pages}


# --------------------------------------------------------------------------- organizar
@app.post("/api/merge")
@tool
def merge(wd: Path, files: list[UploadFile] = File(...)):
    items = save_uploads(files, wd, PDF_EXT)
    if len(items) < 2:
        raise ToolError("Selecciona al menos 2 PDF para unir.")
    out = pikepdf.Pdf.new()
    for p, name in items:
        try:
            src = pikepdf.open(p)
        except pikepdf.PasswordError:
            raise ToolError(f"'{name}' está protegido con contraseña.")
        out.pages.extend(src.pages)
    dest = wd / "out.pdf"
    out.save(dest)
    return respond(dest, "unido.pdf", wd)


@app.post("/api/split")
@tool
def split(wd: Path, file: UploadFile = File(...), mode: str = Form("ranges"),
          ranges: str = Form(""), every: int = Form(1), merge_output: bool = Form(False)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    pdf = pikepdf.open(src)
    total = len(pdf.pages)
    if mode == "every":
        n = max(1, every)
        groups = [list(range(i, min(i + n, total))) for i in range(0, total, n)]
    elif mode == "extract":
        groups = [parse_ranges(ranges, total)]
    else:
        groups = parse_groups(ranges, total)
    if merge_output:
        groups = [[p for g in groups for p in g]]
    outs = []
    for gi, g in enumerate(groups):
        o = pikepdf.Pdf.new()
        for idx in g:
            o.pages.append(pdf.pages[idx])
        dest = wd / f"part_{gi:04d}.pdf"
        o.save(dest)
        label = f"{g[0] + 1}-{g[-1] + 1}" if len(g) > 1 else f"{g[0] + 1}"
        outs.append((dest, f"{stem(name)}_{label}.pdf"))
    return output_many(outs, wd, f"{stem(name)}_dividido.zip")


@app.post("/api/remove-pages")
@tool
def remove_pages(wd: Path, file: UploadFile = File(...), pages: str = Form(...)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    pdf = pikepdf.open(src)
    rm = set(parse_ranges(pages, len(pdf.pages)))
    if len(rm) >= len(pdf.pages):
        raise ToolError("No puedes eliminar todas las páginas.")
    for idx in sorted(rm, reverse=True):
        del pdf.pages[idx]
    dest = wd / "out.pdf"
    pdf.save(dest)
    return respond(dest, f"{stem(name)}_editado.pdf", wd)


@app.post("/api/organize")
@tool
def organize(wd: Path, file: UploadFile = File(...), order: str = Form(...)):
    """order: JSON [{"src": idx|-1 (en blanco), "rotate": 0|90|180|270}]"""
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    spec = parse_json(order, [])
    if not spec:
        raise ToolError("El documento resultante no tiene páginas.")
    doc = open_fitz(src)
    out = fitz.open()
    for item in spec:
        s = int(item.get("src", -1))
        if s < 0:
            ref = doc[0].rect if doc.page_count else fitz.paper_rect("a4")
            out.new_page(width=ref.width, height=ref.height)
        else:
            if s >= doc.page_count:
                raise ToolError("Página inexistente en el orden indicado.")
            out.insert_pdf(doc, from_page=s, to_page=s)
        rot = int(item.get("rotate", 0)) % 360
        if rot:
            pg = out[-1]
            pg.set_rotation((pg.rotation + rot) % 360)
    dest = wd / "out.pdf"
    save_fitz(out, dest)
    return respond(dest, f"{stem(name)}_organizado.pdf", wd)


@app.post("/api/rotate")
@tool
def rotate(wd: Path, files: list[UploadFile] = File(...), angle: int = Form(90),
           pages: str = Form("")):
    items = save_uploads(files, wd, PDF_EXT)
    outs = []
    for i, (src, name) in enumerate(items):
        pdf = pikepdf.open(src)
        for idx in parse_ranges(pages, len(pdf.pages)):
            pdf.pages[idx].rotate(angle, relative=True)
        dest = wd / f"out_{i}.pdf"
        pdf.save(dest)
        outs.append((dest, f"{stem(name)}_rotado.pdf"))
    return output_many(outs, wd, "rotados.zip")


# --------------------------------------------------------------------------- optimizar
@app.post("/api/compress")
@tool
def compress(wd: Path, files: list[UploadFile] = File(...), level: str = Form("recommended")):
    items = save_uploads(files, wd, PDF_EXT)
    settings = {"low": ("/printer", 200), "recommended": ("/ebook", 150), "extreme": ("/screen", 72)}
    preset, dpi = settings.get(level, settings["recommended"])
    outs, before, after = [], 0, 0
    for i, (src, name) in enumerate(items):
        dest = wd / f"out_{i}.pdf"
        cmd = ["gs", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5", f"-dPDFSETTINGS={preset}",
               "-dNOPAUSE", "-dBATCH", "-dQUIET", "-dSAFER", "-dDetectDuplicateImages=true",
               "-dCompressFonts=true", "-dDownsampleColorImages=true",
               "-dDownsampleGrayImages=true", "-dDownsampleMonoImages=true",
               f"-dColorImageResolution={dpi}", f"-dGrayImageResolution={dpi}",
               f"-dMonoImageResolution={max(dpi * 2, 300)}",
               f"-sOutputFile={dest}", str(src)]
        p = run(cmd)
        if p.returncode != 0 or not dest.exists() or dest.stat().st_size == 0:
            raise ToolError(f"No se pudo comprimir '{name}'. Prueba 'Reparar PDF'.")
        # optimización estructural adicional
        try:
            with pikepdf.open(dest, allow_overwriting_input=True) as pdf:
                pdf.remove_unreferenced_resources()
                pdf.save(dest, compress_streams=True,
                         object_stream_mode=pikepdf.ObjectStreamMode.generate)
        except Exception:  # noqa: BLE001
            pass
        if dest.stat().st_size >= src.stat().st_size:
            shutil.copy(src, dest)
        before += src.stat().st_size
        after += dest.stat().st_size
        outs.append((dest, f"{stem(name)}_comprimido.pdf"))
    if len(outs) == 1:
        r = respond(outs[0][0], outs[0][1], wd)
    else:
        r = respond(zip_files(outs, wd / "out.zip"), "comprimidos.zip", wd)
    r.headers["X-Size-Before"] = str(before)
    r.headers["X-Size-After"] = str(after)
    return r


@app.post("/api/repair")
@tool
def repair(wd: Path, file: UploadFile = File(...)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    dest = wd / "out.pdf"
    ok = False
    try:
        with pikepdf.open(src, attempt_recovery=True) as pdf:
            pdf.save(dest)
        ok = True
    except Exception:  # noqa: BLE001
        pass
    if not ok:
        p = run(["gs", "-o", str(dest), "-sDEVICE=pdfwrite", "-dSAFER", "-dQUIET", str(src)])
        ok = p.returncode == 0 and dest.exists() and dest.stat().st_size > 0
    if not ok:
        try:
            doc = fitz.open(src)
            doc.save(dest, garbage=4, deflate=True, clean=True)
            ok = True
        except Exception:  # noqa: BLE001
            pass
    if not ok:
        raise ToolError("El archivo está demasiado dañado para recuperarlo.")
    return respond(dest, f"{stem(name)}_reparado.pdf", wd)


@app.post("/api/ocr")
@tool
def ocr(wd: Path, file: UploadFile = File(...), langs: str = Form(""),
        force: bool = Form(False), deskew: bool = Form(True)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    langs = re.sub(r"[^a-z_+]", "", langs or OCR_LANGS_DEFAULT) or "spa+eng"
    dest = wd / "out.pdf"
    cmd = ["ocrmypdf", "-l", langs, "--output-type", "pdf", "--rotate-pages",
           "--jobs", "2", "--optimize", "1"]
    cmd += ["--force-ocr"] if force else ["--skip-text"]
    if deskew and force:
        cmd.append("--deskew")
    p = run(cmd + [str(src), str(dest)])
    if p.returncode not in (0, 6) or not dest.exists():  # 6 = ya tenía texto
        if p.returncode == 6:
            shutil.copy(src, dest)
        else:
            raise ToolError("Falló el OCR: " + p.stderr.decode(errors="ignore")[-300:])
    return respond(dest, f"{stem(name)}_ocr.pdf", wd)


# --------------------------------------------------------------------------- convertir a PDF
def soffice_convert(src: Path, wd: Path, target: str) -> Path:
    profile = wd / "lo_profile"
    outdir = wd / "lo_out"
    outdir.mkdir(exist_ok=True)
    p = run(["soffice", f"-env:UserInstallation=file://{profile}", "--headless", "--norestore",
             "--nolockcheck", "--convert-to", target, "--outdir", str(outdir), str(src)])
    out = outdir / (src.stem + "." + target.split(":")[0])
    if p.returncode != 0 or not out.exists():
        raise ToolError("LibreOffice no pudo convertir el archivo.")
    return out


@app.post("/api/office-to-pdf")
@tool
def office_to_pdf(wd: Path, files: list[UploadFile] = File(...), merge_output: bool = Form(False)):
    items = save_uploads(files, wd, OFFICE_EXT)
    outs = []
    for src, name in items:
        out = soffice_convert(src, wd, "pdf")
        dest = wd / f"{src.stem}.pdf"
        shutil.move(out, dest)
        outs.append((dest, f"{stem(name)}.pdf"))
    if merge_output and len(outs) > 1:
        m = pikepdf.Pdf.new()
        for p, _ in outs:
            m.pages.extend(pikepdf.open(p).pages)
        dest = wd / "merged.pdf"
        m.save(dest)
        return respond(dest, "convertido.pdf", wd)
    return output_many(outs, wd, "convertidos.zip")


@app.post("/api/images-to-pdf")
@tool
def images_to_pdf(wd: Path, files: list[UploadFile] = File(...), pagesize: str = Form("a4"),
                  orientation: str = Form("auto"), margin: str = Form("none"),
                  merge_output: bool = Form(True)):
    items = save_uploads(files, wd, IMG_EXT)
    margins = {"none": 0, "small": 20, "big": 50}
    m = margins.get(margin, 0)
    doc = fitz.open()
    for src, name in items:
        try:
            im = Image.open(src)
            frames = []
            for fi in range(getattr(im, "n_frames", 1)):
                im.seek(fi)
                fr = ImageOps.exif_transpose(im.copy())
                if fr.mode not in ("RGB", "L"):
                    bg = Image.new("RGB", fr.size, "white")
                    fr = fr.convert("RGBA")
                    bg.paste(fr, mask=fr.split()[-1])
                    fr = bg
                frames.append(fr)
                if src.suffix.lower() == ".gif":
                    break
        except Exception:  # noqa: BLE001
            raise ToolError(f"No se pudo leer la imagen '{name}'.")
        for fr in frames:
            buf = io.BytesIO()
            fr.save(buf, "JPEG", quality=92)
            iw, ih = fr.size
            if pagesize == "fit":
                pw, ph = iw * 72 / 96 + 2 * m, ih * 72 / 96 + 2 * m
            else:
                r = fitz.paper_rect("letter" if pagesize == "letter" else "a4")
                pw, ph = r.width, r.height
                landscape = orientation == "landscape" or (orientation == "auto" and iw > ih)
                if landscape:
                    pw, ph = ph, pw
            page = doc.new_page(width=pw, height=ph)
            page.insert_image(fitz.Rect(m, m, pw - m, ph - m), stream=buf.getvalue(),
                              keep_proportion=True)
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    base = stem(items[0][1]) if len(items) == 1 else "imagenes"
    return respond(dest, f"{base}.pdf", wd)


def check_url(url: str) -> str:
    u = urlparse(url.strip())
    if u.scheme not in ("http", "https") or not u.hostname:
        raise ToolError("URL inválida (usa http:// o https://).")
    if not ALLOW_PRIVATE_URLS:
        try:
            infos = socket.getaddrinfo(u.hostname, None)
        except socket.gaierror:
            raise ToolError("No se pudo resolver el dominio.")
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                raise ToolError("Por seguridad no se permiten direcciones internas "
                                "(configurable con ALLOW_PRIVATE_URLS=true).")
    return url.strip()


@app.post("/api/html-to-pdf")
@tool
def html_to_pdf(wd: Path, url: str = Form(""), file: UploadFile | None = File(None),
                pagesize: str = Form("A4"), landscape: bool = Form(False)):
    if file is not None and file.filename:
        [(src, name)] = save_uploads([file], wd, HTML_EXT)
        target = src.resolve().as_uri()
        outname = f"{stem(name)}.pdf"
    elif url:
        target = check_url(url)
        outname = safe_name((urlparse(target).hostname or "pagina").replace(".", "_")) + ".pdf"
    else:
        raise ToolError("Indica una URL o sube un archivo HTML.")
    dest = wd / "out.pdf"
    flags = ["--ignore-certificate-errors"] if HTML_IGNORE_CERT_ERRORS else []
    run([CHROMIUM_BIN, "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
         f"--user-data-dir={wd / 'chrome'}", "--no-pdf-header-footer", "--hide-scrollbars",
         "--run-all-compositor-stages-before-draw", "--virtual-time-budget=8000", *flags,
         f"--print-to-pdf={dest}", target], timeout=180)
    if not dest.exists() or dest.stat().st_size == 0:
        raise ToolError("No se pudo generar el PDF de la página.")
    if landscape or pagesize.lower() != "letter":
        # Chromium imprime en Letter por defecto: reescalamos a la hoja pedida
        src_doc = fitz.open(dest)
        r = fitz.paper_rect("letter-l" if pagesize.lower() == "letter" else "a4-l") if landscape \
            else fitz.paper_rect(pagesize.lower())
        out = fitz.open()
        for i in range(src_doc.page_count):
            pg = out.new_page(width=r.width, height=r.height)
            pg.show_pdf_page(pg.rect, src_doc, i)
        dest2 = wd / "out2.pdf"
        save_fitz(out, dest2)
        dest = dest2
    return respond(dest, outname, wd)


# --------------------------------------------------------------------------- convertir desde PDF
@app.post("/api/pdf-to-word")
@tool
def pdf_to_word(wd: Path, file: UploadFile = File(...)):
    from pdf2docx import Converter
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    dest = wd / "out.docx"
    cv = Converter(str(src))
    try:
        cv.convert(str(dest), multi_processing=False)
    finally:
        cv.close()
    return respond(dest, f"{stem(name)}.docx", wd)


@app.post("/api/pdf-to-powerpoint")
@tool
def pdf_to_powerpoint(wd: Path, file: UploadFile = File(...)):
    from pptx import Presentation
    from pptx.util import Emu
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    prs = Presentation()
    first = doc[0].rect
    prs.slide_width = Emu(int(first.width * 12700))
    prs.slide_height = Emu(int(first.height * 12700))
    blank = prs.slide_layouts[6]
    for page in doc:
        pix = page.get_pixmap(dpi=150, alpha=False)
        slide = prs.slides.add_slide(blank)
        slide.shapes.add_picture(io.BytesIO(pix.tobytes("png")), 0, 0,
                                 width=prs.slide_width, height=prs.slide_height)
        txt = page.get_text().strip()
        if txt:
            slide.notes_slide.notes_text_frame.text = txt[:5000]
    dest = wd / "out.pptx"
    prs.save(dest)
    return respond(dest, f"{stem(name)}.pptx", wd)


@app.post("/api/pdf-to-excel")
@tool
def pdf_to_excel(wd: Path, file: UploadFile = File(...)):
    import pdfplumber
    from openpyxl import Workbook
    from openpyxl.utils import get_column_letter
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    wb = Workbook()
    wb.remove(wb.active)
    found = False

    def put(ws, rows):
        for r in rows:
            ws.append([("" if c is None else str(c)) for c in r])
        for col in ws.columns:
            width = max((len(str(c.value or "")) for c in col), default=8)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(width + 2, 8), 60)

    with pdfplumber.open(src) as pdf:
        for pi, page in enumerate(pdf.pages, 1):
            tables = page.extract_tables()
            if not tables:
                tables = page.extract_tables({"vertical_strategy": "text",
                                              "horizontal_strategy": "text"})
                tables = [t for t in tables if t and len(t) > 1 and len(t[0]) > 1]
            for ti, t in enumerate(tables, 1):
                found = True
                ws = wb.create_sheet(f"Pág{pi}" + (f"-T{ti}" if len(tables) > 1 else ""))
                put(ws, t)
        if not found:
            ws = wb.create_sheet("Texto")
            for pi, page in enumerate(pdf.pages, 1):
                for line in (page.extract_text() or "").splitlines():
                    ws.append([pi] + re.split(r"\s{2,}", line.strip()))
    dest = wd / "out.xlsx"
    wb.save(dest)
    return respond(dest, f"{stem(name)}.xlsx", wd)


@app.post("/api/pdf-to-images")
@tool
def pdf_to_images(wd: Path, file: UploadFile = File(...), mode: str = Form("pages"),
                  fmt: str = Form("jpg"), dpi: int = Form(150), pages: str = Form("")):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    dpi = max(50, min(dpi, 600))
    fmt = "png" if fmt == "png" else "jpg"
    outs = []
    if mode == "extract":
        seen = set()
        for pi in parse_ranges(pages, doc.page_count):
            for img in doc[pi].get_images(full=True):
                xref = img[0]
                if xref in seen:
                    continue
                seen.add(xref)
                try:
                    pix = fitz.Pixmap(doc, xref)
                    if pix.n - pix.alpha >= 4:
                        pix = fitz.Pixmap(fitz.csRGB, pix)
                    if pix.width < 16 or pix.height < 16:
                        continue
                    dest = wd / f"img_{xref}.{fmt}"
                    if fmt == "jpg":
                        if pix.alpha:
                            pix = fitz.Pixmap(pix, 0)
                        pix.save(dest, jpg_quality=92)
                    else:
                        pix.save(dest)
                    outs.append((dest, f"{stem(name)}_p{pi + 1}_{len(outs) + 1}.{fmt}"))
                except Exception:  # noqa: BLE001
                    continue
        if not outs:
            raise ToolError("El PDF no contiene imágenes extraíbles.")
    else:
        for pi in parse_ranges(pages, doc.page_count):
            pix = doc[pi].get_pixmap(dpi=dpi, alpha=False)
            dest = wd / f"p_{pi:04d}.{fmt}"
            if fmt == "jpg":
                pix.save(dest, jpg_quality=90)
            else:
                pix.save(dest)
            outs.append((dest, f"{stem(name)}_pagina_{pi + 1}.{fmt}"))
    return output_many(outs, wd, f"{stem(name)}_imagenes.zip")


@app.post("/api/pdf-to-pdfa")
@tool
def pdf_to_pdfa(wd: Path, file: UploadFile = File(...), level: str = Form("2")):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    level = level if level in ("1", "2", "3") else "2"
    dest = wd / "out.pdf"
    p = run(["ocrmypdf", "--skip-text", "--output-type", f"pdfa-{level}", "--optimize", "0",
             str(src), str(dest)])
    if p.returncode not in (0, 6) or not dest.exists():
        raise ToolError("No se pudo convertir a PDF/A: " + p.stderr.decode(errors="ignore")[-300:])
    return respond(dest, f"{stem(name)}_pdfa.pdf", wd)


@app.post("/api/pdf-to-text")
@tool
def pdf_to_text(wd: Path, file: UploadFile = File(...)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    text = "\n\n".join(f"--- Página {i + 1} ---\n{p.get_text()}" for i, p in enumerate(doc))
    dest = wd / "out.txt"
    dest.write_text(text, encoding="utf-8")
    return respond(dest, f"{stem(name)}.txt", wd)


# --------------------------------------------------------------------------- editar
POSITIONS = {
    "top-left": (0, 0), "top-center": (0.5, 0), "top-right": (1, 0),
    "middle-left": (0, 0.5), "center": (0.5, 0.5), "middle-right": (1, 0.5),
    "bottom-left": (0, 1), "bottom-center": (0.5, 1), "bottom-right": (1, 1),
}


@app.post("/api/page-numbers")
@tool
def page_numbers(wd: Path, file: UploadFile = File(...), position: str = Form("bottom-center"),
                 template: str = Form("{n}"), start: int = Form(1), pages: str = Form(""),
                 size: float = Form(11), color: str = Form("#000000"), margin: float = Form(28)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    normalize_rotation(doc)
    targets = parse_ranges(pages, doc.page_count)
    total = len(targets) + start - 1
    fx, fy = POSITIONS.get(position, POSITIONS["bottom-center"])
    rgb = hex_to_rgb(color)
    for k, pi in enumerate(targets):
        page = doc[pi]
        text = template.replace("{n}", str(start + k)).replace("{total}", str(total))
        tw = fitz.get_text_length(text, fontname="helv", fontsize=size)
        r = page.rect
        x = r.x0 + margin + fx * (r.width - 2 * margin - tw)
        y = r.y0 + margin + size + fy * (r.height - 2 * margin - size)
        page.insert_text((x, y), text, fontname="helv", fontsize=size, color=rgb)
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}_numerado.pdf", wd)


def image_with_opacity(data: bytes, opacity: float) -> bytes:
    im = Image.open(io.BytesIO(data)).convert("RGBA")
    if opacity < 1:
        a = im.split()[-1].point(lambda v: int(v * opacity))
        im.putalpha(a)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


@app.post("/api/watermark")
@tool
def watermark(wd: Path, file: UploadFile = File(...), kind: str = Form("text"),
              text: str = Form("CONFIDENCIAL"), size: float = Form(60),
              color: str = Form("#cc0000"), opacity: float = Form(0.3),
              rotation: float = Form(45), position: str = Form("center"),
              mosaic: bool = Form(False), pages: str = Form(""), layer: str = Form("over"),
              image: UploadFile | None = File(None), scale: float = Form(0.4)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    normalize_rotation(doc)
    opacity = max(0.05, min(opacity, 1.0))
    overlay = layer != "under"
    img_bytes = None
    if kind == "image":
        if image is None or not image.filename:
            raise ToolError("Sube una imagen para la marca de agua.")
        img_bytes = image_with_opacity(image.file.read(), opacity)
        iw, ih = Image.open(io.BytesIO(img_bytes)).size
    rgb = hex_to_rgb(color)
    fx, fy = POSITIONS.get(position, POSITIONS["center"])
    for pi in parse_ranges(pages, doc.page_count):
        page = doc[pi]
        r = page.rect
        if kind == "image":
            w = r.width * max(0.05, min(scale, 1.0))
            h = w * ih / iw
            spots = []
            if mosaic:
                for yy in range(int(r.height // (h * 1.5)) + 1):
                    for xx in range(int(r.width // (w * 1.5)) + 1):
                        spots.append((xx * w * 1.5 + w * 0.25, yy * h * 1.5 + h * 0.25))
            else:
                spots.append((fx * (r.width - w), fy * (r.height - h)))
            for x, y in spots:
                page.insert_image(fitz.Rect(x, y, x + w, y + h), stream=img_bytes,
                                  overlay=overlay, rotate=0)
        else:
            tw = fitz.get_text_length(text, fontname="hebo", fontsize=size)
            spots = []
            if mosaic:
                step_x, step_y = tw * 1.3 + 40, size * 4
                y = size
                while y < r.height + size:
                    x = -tw / 2
                    while x < r.width:
                        spots.append((x + tw / 2, y))
                        x += step_x
                    y += step_y
            else:
                m = 30 + size / 2
                spots.append((m + fx * (r.width - 2 * m), m + fy * (r.height - 2 * m)))
            for cx, cy in spots:
                c = fitz.Point(cx, cy)
                origin = fitz.Point(cx - tw / 2, cy + size * 0.35)
                page.insert_text(origin, text, fontname="hebo", fontsize=size, color=rgb,
                                 fill_opacity=opacity, stroke_opacity=opacity, overlay=overlay,
                                 morph=(c, fitz.Matrix(-rotation)))
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}_marca_agua.pdf", wd)


def to_rect(page: fitz.Page, it: dict) -> fitz.Rect:
    r = page.rect
    x, y = float(it.get("x", 0)), float(it.get("y", 0))
    w, h = float(it.get("w", 0)), float(it.get("h", 0))
    return fitz.Rect(r.x0 + x * r.width, r.y0 + y * r.height,
                     r.x0 + (x + w) * r.width, r.y0 + (y + h) * r.height)


@app.post("/api/sign")
@tool
def sign(wd: Path, file: UploadFile = File(...), signature: UploadFile = File(...),
         placements: str = Form(...)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    sig = signature.file.read()
    try:
        im = Image.open(io.BytesIO(sig)).convert("RGBA")
        buf = io.BytesIO()
        im.save(buf, "PNG")
        sig = buf.getvalue()
    except Exception:  # noqa: BLE001
        raise ToolError("La imagen de la firma no es válida.")
    spec = parse_json(placements, [])
    if not spec:
        raise ToolError("Coloca la firma al menos una vez en el documento.")
    doc = open_fitz(src)
    normalize_rotation(doc)
    for it in spec:
        pages = range(doc.page_count) if it.get("all") else [int(it.get("page", 0))]
        for pi in pages:
            if 0 <= pi < doc.page_count:
                doc[pi].insert_image(to_rect(doc[pi], it), stream=sig, keep_proportion=True)
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}_firmado.pdf", wd)


@app.post("/api/edit")
@tool
def edit(wd: Path, file: UploadFile = File(...), items: str = Form(...),
         images: list[UploadFile] = File(default=[])):
    """items: [{type:text|rect|image|line, page, x,y,w,h (0-1), text, size, color, fill, img}]"""
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    spec = parse_json(items, [])
    if not spec:
        raise ToolError("No agregaste ningún cambio.")
    imgs = [im.file.read() for im in images or []]
    doc = open_fitz(src)
    normalize_rotation(doc)
    for it in spec:
        pi = int(it.get("page", 0))
        if not 0 <= pi < doc.page_count:
            continue
        page = doc[pi]
        rect = to_rect(page, it)
        t = it.get("type")
        if t == "text":
            size = float(it.get("size", 12))
            fontname = {"sans": "helv", "serif": "tiro", "mono": "cour"}.get(it.get("font"), "helv")
            if it.get("bold"):
                fontname = {"helv": "hebo", "tiro": "tibo", "cour": "cobo"}[fontname]
            y = rect.y0
            for line in str(it.get("text", "")).splitlines() or [""]:
                y += size
                page.insert_text((rect.x0, y), line, fontname=fontname, fontsize=size,
                                 color=hex_to_rgb(it.get("color")))
                y += size * 0.2
        elif t == "rect":
            fill = hex_to_rgb(it.get("fill", "#ffffff"))
            page.draw_rect(rect, color=None, fill=fill, overlay=True)
        elif t == "outline":
            page.draw_rect(rect, color=hex_to_rgb(it.get("color")), width=2, overlay=True)
        elif t == "highlight":
            page.draw_rect(rect, color=None, fill=hex_to_rgb(it.get("fill", "#ffeb3b")),
                           fill_opacity=0.4, overlay=True)
        elif t == "image":
            k = int(it.get("img", 0))
            if 0 <= k < len(imgs):
                page.insert_image(rect, stream=imgs[k], keep_proportion=True)
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}_editado.pdf", wd)


REDACT_PATTERNS = {
    "email": r"[\w.+-]+@[\w-]+\.[\w.-]+",
    "phone": r"\+?\d[\d\s().-]{7,}\d",
    "id": r"\b\d{9,10}\b|\b\d{3}-?\d{7}-?\d\b",
    "card": r"\b(?:\d[ -]?){13,19}\b",
    "iban": r"\b[A-Z]{2}\d{2}[A-Z0-9 ]{10,30}\b",
}


@app.post("/api/redact")
@tool
def redact(wd: Path, file: UploadFile = File(...), terms: str = Form(""),
           patterns: str = Form(""), areas: str = Form("[]"), case_sensitive: bool = Form(False),
           color: str = Form("#000000")):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    normalize_rotation(doc)
    fill = hex_to_rgb(color)
    words = [t.strip() for t in re.split(r"[\n,;]+", terms) if t.strip()]
    regexes = [REDACT_PATTERNS[p] for p in patterns.split(",") if p in REDACT_PATTERNS]
    count = 0
    for page in doc:
        text = page.get_text()
        found: set[str] = set()
        for w in words:
            if case_sensitive:
                found.add(w)
            else:
                for m in re.finditer(re.escape(w), text, re.IGNORECASE):
                    found.add(m.group(0))
                found.add(w)
        for rx in regexes:
            for m in re.finditer(rx, text):
                found.add(m.group(0).strip())
        for s in found:
            for q in page.search_for(s):
                page.add_redact_annot(q, fill=fill)
                count += 1
    for it in parse_json(areas, []):
        pi = int(it.get("page", 0))
        if 0 <= pi < doc.page_count:
            doc[pi].add_redact_annot(to_rect(doc[pi], it), fill=fill)
            count += 1
    if count == 0:
        raise ToolError("No se encontró nada que censurar.")
    for page in doc:
        page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_PIXELS)
    doc.set_metadata({})
    doc.del_xml_metadata()
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    r = respond(dest, f"{stem(name)}_censurado.pdf", wd)
    r.headers["X-Redactions"] = str(count)
    return r


@app.post("/api/crop")
@tool
def crop(wd: Path, file: UploadFile = File(...), mode: str = Form("auto"),
         top: float = Form(0), right: float = Form(0), bottom: float = Form(0),
         left: float = Form(0), pages: str = Form(""), padding: float = Form(5)):
    """Márgenes en mm. mode=auto recorta los bordes en blanco."""
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    normalize_rotation(doc)
    mm = 72 / 25.4
    for pi in parse_ranges(pages, doc.page_count):
        page = doc[pi]
        r = page.rect
        if mode == "auto":
            zoom = 1.0
            pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False, colorspace=fitz.csGRAY)
            im = Image.frombytes("L", (pix.width, pix.height), pix.samples)
            bbox = ImageOps.invert(im).point(lambda v: 255 if v > 12 else 0).getbbox()
            if not bbox:
                continue
            pad = padding * mm
            new = fitz.Rect(bbox[0] / zoom - pad, bbox[1] / zoom - pad,
                            bbox[2] / zoom + pad, bbox[3] / zoom + pad) & fitz.Rect(0, 0, r.width, r.height)
        else:
            new = fitz.Rect(left * mm, top * mm, r.width - right * mm, r.height - bottom * mm)
        if new.is_empty or new.width < 20 or new.height < 20:
            raise ToolError("Los márgenes indicados dejan la página vacía.")
        mb = page.mediabox
        page.set_cropbox(fitz.Rect(new.x0 + mb.x0, new.y0, new.x1 + mb.x0, new.y1))
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}_recortado.pdf", wd)


@app.post("/api/compare")
@tool
def compare(wd: Path, files: list[UploadFile] = File(...)):
    items = save_uploads(files, wd, PDF_EXT)
    if len(items) != 2:
        raise ToolError("Selecciona exactamente 2 PDF para comparar.")
    (pa, na), (pb, nb) = items
    a, b = open_fitz(pa), open_fitz(pb)
    normalize_rotation(a)
    normalize_rotation(b)

    def words(doc):
        out = []
        for pi, page in enumerate(doc):
            for w in page.get_text("words"):
                out.append((w[4], pi, fitz.Rect(w[:4])))
        return out

    wa, wb = words(a), words(b)
    sm = difflib.SequenceMatcher(None, [w[0] for w in wa], [w[0] for w in wb], autojunk=False)
    changes = 0
    red, green = (0.95, 0.25, 0.25), (0.2, 0.75, 0.3)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            continue
        changes += 1
        for _, pi, rect in wa[i1:i2]:
            a[pi].draw_rect(rect, color=None, fill=red, fill_opacity=0.35, overlay=True)
        for _, pi, rect in wb[j1:j2]:
            b[pi].draw_rect(rect, color=None, fill=green, fill_opacity=0.35, overlay=True)
    # comparación visual para páginas sin texto (escaneos)
    for pi in range(min(a.page_count, b.page_count)):
        if a[pi].get_text().strip() or b[pi].get_text().strip():
            continue
        ia = a[pi].get_pixmap(dpi=50, alpha=False)
        ib = b[pi].get_pixmap(dpi=50, alpha=False)
        im1 = Image.frombytes("RGB", (ia.width, ia.height), ia.samples)
        im2 = Image.frombytes("RGB", (ib.width, ib.height), ib.samples).resize(im1.size)
        bbox = ImageChops.difference(im1, im2).convert("L").point(lambda v: 255 if v > 40 else 0).getbbox()
        if bbox:
            changes += 1
            k = 72 / 50
            b[pi].draw_rect(fitz.Rect(*[v * k for v in bbox]), color=(0.95, 0.5, 0), width=3)
    out = fitz.open()
    gap = 20
    hdr = 30
    for pi in range(max(a.page_count, b.page_count)):
        ra = a[pi].rect if pi < a.page_count else None
        rb = b[pi].rect if pi < b.page_count else None
        w1 = ra.width if ra else rb.width
        w2 = rb.width if rb else ra.width
        h = max(ra.height if ra else 0, rb.height if rb else 0)
        page = out.new_page(width=w1 + w2 + gap, height=h + hdr)
        page.insert_text((10, 20), f"Original: {na}  (pág. {pi + 1})", fontsize=10, color=red)
        page.insert_text((w1 + gap + 10, 20), f"Modificado: {nb}  (pág. {pi + 1})", fontsize=10,
                         color=green)
        if ra:
            page.show_pdf_page(fitz.Rect(0, hdr, w1, hdr + ra.height), a, pi)
        if rb:
            page.show_pdf_page(fitz.Rect(w1 + gap, hdr, w1 + gap + w2, hdr + rb.height), b, pi)
        page.draw_line((w1 + gap / 2, 0), (w1 + gap / 2, h + hdr), color=(0.7, 0.7, 0.7))
    dest = wd / "out.pdf"
    save_fitz(out, dest)
    r = respond(dest, "comparacion.pdf", wd)
    r.headers["X-Changes"] = str(changes)
    return r


@app.post("/api/metadata")
@tool
def metadata(wd: Path, file: UploadFile = File(...), title: str = Form(""),
             author: str = Form(""), subject: str = Form(""), keywords: str = Form(""),
             clear: bool = Form(False)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    doc = open_fitz(src)
    if clear:
        doc.set_metadata({})
        doc.del_xml_metadata()
    md = doc.metadata or {}
    for k, v in (("title", title), ("author", author), ("subject", subject), ("keywords", keywords)):
        if v:
            md[k] = v
    doc.set_metadata(md)
    dest = wd / "out.pdf"
    save_fitz(doc, dest)
    return respond(dest, f"{stem(name)}.pdf", wd)


# --------------------------------------------------------------------------- seguridad
@app.post("/api/unlock")
@tool
def unlock(wd: Path, file: UploadFile = File(...), password: str = Form("")):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    try:
        pdf = pikepdf.open(src, password=password)
    except pikepdf.PasswordError:
        raise ToolError("Contraseña incorrecta.")
    dest = wd / "out.pdf"
    pdf.save(dest)
    return respond(dest, f"{stem(name)}_desbloqueado.pdf", wd)


@app.post("/api/protect")
@tool
def protect(wd: Path, file: UploadFile = File(...), password: str = Form(...),
            owner_password: str = Form(""), allow_print: bool = Form(True),
            allow_copy: bool = Form(False), allow_modify: bool = Form(False)):
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    if len(password) < 4:
        raise ToolError("La contraseña debe tener al menos 4 caracteres.")
    try:
        pdf = pikepdf.open(src)
    except pikepdf.PasswordError:
        raise ToolError("El PDF ya está protegido.")
    perms = pikepdf.Permissions(
        print_lowres=allow_print, print_highres=allow_print,
        extract=allow_copy, accessibility=True,
        modify_annotation=allow_modify, modify_form=allow_modify,
        modify_other=allow_modify, modify_assembly=allow_modify)
    dest = wd / "out.pdf"
    pdf.save(dest, encryption=pikepdf.Encryption(
        user=password, owner=owner_password or password + "#owner", R=6, allow=perms))
    return respond(dest, f"{stem(name)}_protegido.pdf", wd)


@app.post("/api/flatten")
@tool
def flatten(wd: Path, file: UploadFile = File(...)):
    """Aplana formularios y anotaciones en el contenido de la página."""
    [(src, name)] = save_uploads([file], wd, PDF_EXT)
    pdf = pikepdf.open(src)
    pdf.generate_appearance_streams()
    pdf.flatten_annotations(mode="all")
    if "/AcroForm" in pdf.Root:
        del pdf.Root["/AcroForm"]
    dest = wd / "out.pdf"
    pdf.save(dest)
    return respond(dest, f"{stem(name)}_aplanado.pdf", wd)


# --------------------------------------------------------------------------- estáticos
@app.exception_handler(413)
async def too_large(_: Request, __):
    return JSONResponse({"detail": f"Archivo demasiado grande (máx. {MAX_UPLOAD_MB} MB)."}, 413)


app.mount("/branding", StaticFiles(directory=BRANDING_DIR, check_dir=False), name="branding")
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")

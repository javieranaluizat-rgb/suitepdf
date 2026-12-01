# PDF Suite — herramientas PDF autoalojadas

App web (HTTPS) con las herramientas PDF de uso diario, para correr en Docker sobre AlmaLinux.
Todo se procesa en **tu** servidor: los archivos no salen de la red y se borran al terminar
(se trabajan en RAM/tmpfs; además hay una limpieza automática de restos con más de 1 hora).

## Herramientas incluidas (32)

| Categoría | Herramientas |
|---|---|
| **Organizar** | Unir · Dividir (por rangos / cada N páginas) · Eliminar páginas · Extraer páginas · Organizar (miniaturas: arrastrar, rotar, duplicar, borrar, páginas en blanco) · Rotar |
| **Optimizar** | Comprimir (3 niveles, muestra el % ahorrado) · Reparar · OCR (español/inglés, endereza y rota) · PDF a PDF/A (1b/2b/3b) |
| **Convertir a PDF** | Word · Excel · PowerPoint (DOC/DOCX/ODT/RTF/TXT, XLS/XLSX/ODS/CSV, PPT/PPTX/ODP) · Imagen a PDF (JPG/PNG/TIFF/WEBP/HEIC) · Escanear a PDF (cámara del móvil) · HTML/URL a PDF |
| **Convertir desde PDF** | PDF a Word (DOCX editable) · PDF a Excel (detecta tablas) · PDF a PowerPoint · PDF a JPG/PNG (o extraer imágenes) · PDF a texto |
| **Editar** | Editar PDF (texto, imágenes, tapar, resaltar, recuadros) · Firmar (dibujar, escribir o subir firma y colocarla con clic) · Marca de agua (texto o imagen, mosaico, opacidad) · Numerar páginas · Recortar (automático o en mm) · Comparar dos PDF (lado a lado con diferencias marcadas) · Metadatos · Aplanar formularios |
| **Seguridad** | Proteger con contraseña (AES-256 + permisos) · Desbloquear · Censurar (texto, correos, teléfonos, cédulas, tarjetas y áreas; borrado real, no solo un recuadro negro) |

Extras: varios archivos a la vez (resultado en ZIP), "continuar con otra herramienta" sobre el
resultado, modo oscuro, diseño adaptable a móvil y sin dependencias de internet (no usa CDNs).

**Qué no incluye:** las funciones de IA de los servicios en la nube (traducir o resumir PDF) ni la
firma electrónica con certificado digital. "Firmar" coloca una firma visual (imagen).

## Arquitectura

```
Navegador ──HTTPS:443──▶ pdf-nginx (TLS, límites, cabeceras de seguridad, login opcional)
                             │ red interna "pdfnet"
                             ▼
                         pdf-app (FastAPI + PyMuPDF, pikepdf, Ghostscript, LibreOffice,
                                  Tesseract/OCRmyPDF, Chromium)  ← sin puertos publicados
```

## Instalación en AlmaLinux 8/9

```bash
# 1. Copiar la carpeta al servidor (ej. /opt/pdf-suite) y entrar
cd /opt/pdf-suite

# 2. Configurar
cp .env.example .env
vi .env          # SERVER_NAME y puertos (ver "Convivir con el portal")

# 3. Certificado: copia el de tu empresa como certs/fullchain.pem y certs/privkey.pem
#    (o deja que el instalador cree uno autofirmado)

# 4. Instalar (instala Docker si no existe, abre firewalld, construye y arranca)
sudo ./scripts/install-almalinux.sh pdf.miempresa.com
```

La primera construcción tarda 5–10 minutos (descarga LibreOffice, Tesseract y Chromium; la imagen
pesa ~3 GB). Recomendado: 4 vCPU, 4–8 GB de RAM.

### Convivir con el portal que ya tienen

Si el portal ya ocupa 80/443 tienes dos opciones:

**A) Puertos propios** — en `.env`:
```
HTTP_PORT=8080
HTTPS_PORT=8443
HTTPS_REDIRECT_PORT=:8443
```
Acceso: `https://servidor:8443/`.

**B) Detrás del proxy del portal (subdominio, recomendado)** — no levantes `pdf-nginx`:
```bash
docker compose up -d --build pdf-app
docker network connect pdfnet <contenedor-proxy-del-portal>
```
y agrega en el Nginx del portal (ajusta certificados):
```nginx
server {
    listen 443 ssl;
    server_name pdf.miempresa.com;
    ssl_certificate     /ruta/fullchain.pem;
    ssl_certificate_key /ruta/privkey.pem;
    client_max_body_size 200m;
    proxy_read_timeout 900s;
    location / {
        proxy_pass http://pdf-app:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```
(Si el portal usa Traefik/Caddy es la misma idea: apuntar a `pdf-app:8000` en la red `pdfnet`.)

### Certificado Let's Encrypt (si el servidor es público)

```bash
dnf install -y certbot
docker compose stop pdf-nginx
certbot certonly --standalone -d pdf.miempresa.com
cp /etc/letsencrypt/live/pdf.miempresa.com/{fullchain,privkey}.pem certs/
docker compose start pdf-nginx
```

### Login (opcional)

```bash
./scripts/add-user.sh usuario1     # crea usuario/contraseña en Nginx
```
Para quitarlo: `rm nginx/auth/basic.conf && docker compose restart pdf-nginx`.

## Marca institucional

Logos en `branding/` (ver `branding/LEEME.md`) y textos/color con `BRAND_*` en `.env`.

## Configuración (`.env`)

| Variable | Defecto | Descripción |
|---|---|---|
| `SERVER_NAME` | — | Dominio o IP |
| `HTTP_PORT` / `HTTPS_PORT` | 80 / 443 | Puertos del host |
| `MAX_UPLOAD_MB` | 200 | Tamaño máximo por archivo |
| `WORKERS` | 4 | Procesos de la app (≈ núm. de CPU) |
| `APP_MEMORY` / `TMP_SIZE` | 4g / 4g | Límite de RAM y del espacio temporal (tmpfs) |
| `RATE_LIMIT` | 10r/s | Límite de peticiones por IP |
| `OCR_LANGS` | spa+eng | Idiomas OCR por defecto |
| `ALLOW_PRIVATE_URLS` | false | HTML a PDF: permitir URLs de la intranet |
| `HTML_IGNORE_CERT_ERRORS` | false | HTML a PDF: aceptar certificados autofirmados |

## Operación

```bash
docker compose ps                     # estado
docker compose logs -f pdf-app        # logs
docker compose up -d --build          # actualizar tras cambiar el código
docker compose down                   # detener
```
Salud: `https://servidor/api/health`.

## Seguridad

- Contenedor de la app de solo lectura, sin capabilities, usuario no root, sin puertos expuestos.
- Archivos solo en tmpfs; se borran al responder.
- TLS 1.2/1.3, HSTS, CSP estricta, límite de tamaño y de peticiones en Nginx.
- HTML a PDF bloquea por defecto las IP internas (evita SSRF).
- SELinux puede quedar en modo `Enforcing` (los volúmenes usan `:Z`).

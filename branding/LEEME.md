# Marca institucional

Coloca aquí los archivos oficiales (los entrega Comunicación). Todos son opcionales:

| Archivo | Uso |
|---|---|
| `logo.svg` o `logo.png` | Logo de la cabecera (fondo transparente, horizontal, ~400×100 px o SVG) |
| `logo-dark.svg` o `logo-dark.png` | Versión en blanco/negativo para el modo oscuro. Si no existe, el logo normal se muestra sobre una placa blanca |
| `favicon.png` | Icono de la pestaña (cuadrado, 64×64 o 128×128) |

Los textos y el color se configuran en `.env` (`BRAND_NAME`, `BRAND_SUBTITLE`, `BRAND_COLOR`, `BRAND_FOOTER`).

- Cambiar un logo: reemplaza el archivo y recarga la página (no hace falta reiniciar).
- Cambiar el `.env`: `docker compose up -d`.

Los archivos de logo no se suben a git (ver `.gitignore`); quedan solo en el servidor.

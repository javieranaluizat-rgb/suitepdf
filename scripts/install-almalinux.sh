#!/usr/bin/env bash
# Instalador para AlmaLinux 8/9 (también Rocky/RHEL). Ejecutar como root desde la carpeta del proyecto:
#   sudo ./scripts/install-almalinux.sh pdf.miempresa.com
set -euo pipefail
cd "$(dirname "$0")/.."
DOMAIN="${1:-$(hostname -f)}"

if ! command -v docker >/dev/null 2>&1; then
  echo ">> Instalando Docker CE..."
  dnf -y install dnf-plugins-core
  dnf config-manager --add-repo https://download.docker.com/linux/rhel/docker-ce.repo
  dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
else
  echo ">> Docker ya está instalado (se reutiliza, igual que para el portal)."
fi

[ -f .env ] || { cp .env.example .env; sed -i "s/^SERVER_NAME=.*/SERVER_NAME=${DOMAIN}/" .env; echo ">> Creado .env (revisa los puertos si el portal ya usa 80/443)"; }
set -a; . ./.env; set +a

if [ ! -f certs/fullchain.pem ] || [ ! -f certs/privkey.pem ]; then
  echo ">> No hay certificado en ./certs: generando uno autofirmado para ${DOMAIN}"
  IP="$(hostname -I | awk '{print $1}')"
  ./scripts/gen-selfsigned.sh "$DOMAIN" "${IP:-127.0.0.1}"
fi

if systemctl is-active --quiet firewalld; then
  echo ">> Abriendo puertos ${HTTP_PORT:-80}/${HTTPS_PORT:-443} en firewalld"
  firewall-cmd --permanent --add-port="${HTTP_PORT:-80}/tcp" --add-port="${HTTPS_PORT:-443}/tcp"
  firewall-cmd --reload
fi

# SELinux: los volúmenes usan la opción :Z en docker-compose.yml, no hace falta desactivarlo.
if command -v getenforce >/dev/null && [ "$(getenforce)" = "Enforcing" ] && [ "${HTTPS_PORT:-443}" != "443" ]; then
  semanage port -a -t http_port_t -p tcp "${HTTPS_PORT}" 2>/dev/null || true
fi

echo ">> Construyendo e iniciando (la primera vez tarda ~5-10 min)..."
docker compose up -d --build
docker compose ps
echo
echo "Listo: https://${DOMAIN}$( [ "${HTTPS_PORT:-443}" = "443" ] || echo ":${HTTPS_PORT}" )/"

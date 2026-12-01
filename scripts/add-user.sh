#!/usr/bin/env bash
# Activa autenticación básica (usuario/contraseña) en Nginx. Uso: ./scripts/add-user.sh usuario
set -euo pipefail
cd "$(dirname "$0")/.."
USER_NAME="${1:?Uso: $0 usuario}"
read -rsp "Contraseña para ${USER_NAME}: " PASS; echo
HASH=$(openssl passwd -apr1 "$PASS")
touch nginx/auth/.htpasswd
sed -i "/^${USER_NAME}:/d" nginx/auth/.htpasswd
echo "${USER_NAME}:${HASH}" >> nginx/auth/.htpasswd
cat > nginx/auth/basic.conf <<'CONF'
auth_basic "PDF Suite";
auth_basic_user_file /etc/nginx/auth/.htpasswd;
CONF
docker compose exec pdf-nginx nginx -s reload 2>/dev/null || true
echo "Usuario ${USER_NAME} agregado. Para desactivar el login: rm nginx/auth/basic.conf && docker compose restart pdf-nginx"

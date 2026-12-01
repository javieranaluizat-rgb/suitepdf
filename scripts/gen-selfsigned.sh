#!/usr/bin/env bash
# Genera un certificado autofirmado (válido 825 días) para pruebas o uso interno.
# Uso: ./scripts/gen-selfsigned.sh pdf.miempresa.local [IP]
set -euo pipefail
CN="${1:-localhost}"
IP="${2:-127.0.0.1}"
DIR="$(cd "$(dirname "$0")/.." && pwd)/certs"
mkdir -p "$DIR"
openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout "$DIR/privkey.pem" -out "$DIR/fullchain.pem" \
  -subj "/CN=$CN" \
  -addext "subjectAltName=DNS:$CN,DNS:localhost,IP:$IP" \
  -addext "extendedKeyUsage=serverAuth"
chmod 644 "$DIR/fullchain.pem"; chmod 640 "$DIR/privkey.pem"
echo "Certificado creado en $DIR (CN=$CN, IP=$IP)"

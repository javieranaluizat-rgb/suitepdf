FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    DEBIAN_FRONTEND=noninteractive HOME=/tmp

# Motores: Ghostscript (compresión/PDF-A), LibreOffice (Office->PDF), Tesseract (OCR),
# Chromium (HTML->PDF), qpdf, fuentes compatibles con Office.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ghostscript qpdf pngquant unpaper \
      libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
      tesseract-ocr tesseract-ocr-spa tesseract-ocr-eng tesseract-ocr-osd \
      chromium \
      fonts-dejavu fonts-liberation fonts-liberation2 fonts-crosextra-carlito \
      fonts-crosextra-caladea fonts-noto-core fonts-noto-color-emoji \
      libgl1 libglib2.0-0 tini curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY main.py .
COPY static ./static

RUN useradd -r -u 10001 -m -d /home/pdf pdf && mkdir -p /tmp/pdfsuite && chown pdf /tmp/pdfsuite
USER pdf
ENV HOME=/home/pdf

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port 8000 --workers ${WORKERS:-4} --proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 75"]

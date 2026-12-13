# Satu layanan untuk deploy (Render): build frontend, lalu backend FastAPI menyajikan API + frontend di alamat yang sama.
# Pengembangan lokal tetap memakai docker-compose.yml atau jalankan-dev.bat.
FROM node:22-alpine AS frontend
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
# Tesseract: membaca jam yang tercetak di foto pengamatan PVMBG (app/photo_time.py).
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY backend/data/content ./data/content
COPY backend/data/scenarios ./data/scenarios
COPY --from=frontend /web/dist ./static
ENV FRONTEND_DIST=/app/static
EXPOSE 8000
# Render memberi port lewat $PORT.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY wsgi.py create_admin.py ./
# Private KYC/photo storage must be a mounted volume, never baked into the image.
RUN useradd --system --uid 10001 appuser && mkdir -p /srv/private_uploads && chown appuser /srv/private_uploads
USER appuser
ENV PRIVATE_UPLOAD_ROOT=/srv/private_uploads APP_ENV=production
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:5000/api/health').status==200 else 1)"
CMD ["waitress-serve", "--listen=0.0.0.0:5000", "--threads=8", "wsgi:app"]

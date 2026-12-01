FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8000
WORKDIR /app

COPY pyproject.toml ./
COPY src ./src
RUN pip install .

COPY config ./config
COPY tests/fixtures ./tests/fixtures

# Ejecutar sin privilegios de root
RUN useradd -m bot && mkdir -p data reports && chown -R bot:bot /app
USER bot
VOLUME ["/app/data", "/app/reports"]
EXPOSE 8000

CMD ["sh", "-c", "uvicorn pricewatch.api:app --host 0.0.0.0 --port ${PORT:-8000}"]

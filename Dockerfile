FROM python:3.11-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY simulator ./simulator
COPY consumer ./consumer
COPY api ./api
COPY mcp_server ./mcp_server
COPY agent ./agent
COPY sql ./sql
COPY web ./web

RUN useradd -m -u 1000 factorytrace && chown -R factorytrace:factorytrace /app
USER factorytrace

EXPOSE 8000
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]

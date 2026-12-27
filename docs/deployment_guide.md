# FactoryTrace — Real-World Deployment Guide

FactoryTrace supports **three clean deployment tiers** depending on where you want to showcase it for your Apple application.

---

## Tier 1: Zero-Cost Public Portfolio URL (Recommended for Resume Link)

The entire `web/` folder is a **zero-build-step, self-contained ES module application** backed by real pre-computed outputs exported from the 1,000,129-event Python simulator (`web/data/factorytrace_bundle.js`, ~143 KB).

### Option A — GitHub Pages (Free, HTTPS, 2 minutes)
1. Push this repository to GitHub (`main` branch).
2. Open **Settings → Pages → Build and deployment → Source: GitHub Actions** (or copy `web/` to `docs/` / deploy with `actions/deploy-pages`).
3. Your resume link goes live at `https://<username>.github.io/factorytrace/`.

### Option B — Vercel (Included `web/vercel.json`)
```bash
cd web
npx vercel --prod
```

### Option C — Netlify / Cloudflare Pages (Included `web/_redirects`)
- Set **Build command:** *(empty — no build step needed)*
- Set **Publish directory:** `web`

---

## Tier 2: Live Local Backend (Web UI + Real SQLite + MCP + AI Agent)

Zero Docker or PostgreSQL needed — uses Python stdlib + `requirements-dev.txt`:

```bash
make rebuild   # Builds 1,000,129 synthetic events, benchmarks SQL, exports web bundle
make eval      # Runs 16-scenario AI agent evaluation
make demo      # Serves http://127.0.0.1:8787 with live /api/* endpoints
```

Click **Connect Live API** inside the web header to switch from static bundle mode to live SQLite queries.

---

## Tier 3: Full Production-Style Docker Compose Stack

Starts **PostgreSQL 16**, **Apache Kafka (KRaft mode, zero ZooKeeper)**, **SeaweedFS** (S3-compatible object store), **Grafana** (pre-provisioned dashboard + failure-spike alert), **FastAPI**, **Python Consumer**, and **Nginx Web UI**:

```bash
cp .env.example .env
# Edit .env with strong local passwords & HMAC secret
make docker-up
```

| Service | URL |
|---|---|
| FactoryTrace Web Studio | `http://localhost:8080` |
| FastAPI OpenAPI Docs | `http://localhost:8000/docs` |
| Grafana Dashboard | `http://localhost:3000` |
| SeaweedFS S3 Endpoint | `http://localhost:8333` |
| Kafka Broker (KRaft) | `localhost:9092` |
| PostgreSQL 16 | `localhost:5432` |

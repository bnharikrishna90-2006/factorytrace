# FactoryTrace — One-command workflows
PYTHON ?= python3
EVENTS ?= 1000000
SEED ?= 20261227
PORT ?= 8787

.PHONY: help rebuild eval test demo docker-up docker-down report clean

help:
	@echo "FactoryTrace targets:"
	@echo "  make rebuild      Generate $(EVENTS) synthetic events, load DB, run SQL benchmarks & export web bundle"
	@echo "  make eval         Run the 16-scenario AI RCA agent evaluation suite"
	@echo "  make test         Run pytest test suite"
	@echo "  make demo         Serve live FactoryTrace web app & local SQLite API on http://localhost:$(PORT)"
	@echo "  make report       Generate weekly Excel report (.xlsx) via openpyxl (or CSV fallback)"
	@echo "  make docker-up    Start full Kafka KRaft + PostgreSQL + SeaweedFS + Grafana + API + Web stack"
	@echo "  make docker-down  Stop Docker Compose stack"
	@echo "  make clean        Remove generated local DB and temp artifacts"

rebuild:
	$(PYTHON) -m simulator --events $(EVENTS) --seed $(SEED) --db data/factorytrace.db --export-bundle web/data/factorytrace_bundle.js

eval:
	$(PYTHON) -m agent.evaluate --db data/factorytrace.db --out web/data/eval_results.json

test:
	$(PYTHON) -m pytest -q

demo:
	$(PYTHON) -m api.local_server --db data/factorytrace.db --web web --port $(PORT)

report:
	$(PYTHON) -m api.reports --db data/factorytrace.db --out data/exports/weekly_factorytrace_report.xlsx

docker-up:
	docker compose up --build -d

docker-down:
	docker compose down

clean:
	rm -rf data/*.db data/*.db-wal data/*.db-shm data/object_store data/exports data/*.jsonl

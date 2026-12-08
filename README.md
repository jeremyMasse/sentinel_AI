# Sentinel AI — AIOps incident intelligence (prototype)

An independent portfolio project by Jérémy Massé. Three synthetic incidents, an actual robust statistical detector (median/MAD, 2 consecutive samples above threshold), evidence-based root-cause ranking and an optional live OpenAI analysis. The demo never connects to real ExtraPilot services.

## Start

Requires Node.js 20+. No npm dependencies.
```sh
npm run build
npm test
npm start
```
Open http://localhost:3000. Alternatively open public/sentinel-ai.html directly; it is fully self-contained and works offline.

## Architecture

Synthetic telemetry → robust anomaly detector → temporal/dependency correlation → ranked causal hypotheses + playbook suggestions → optional LLM synthesis from explicit evidence → human validation.

The scores are heuristics, not calibrated probabilities. Synthetic data is deterministic to enable reproducible tests. This is not a production observability system.

## Portfolio integration (Next.js)

Copy public/sentinel-ai.html to your Next.js project's public/sentinel-ai.html. Add a link to /sentinel-ai.html in your existing "Projets clés" section, or create a dedicated project detail page. Deploy through your normal pipeline. The static demo is entirely client-side, with no paid API or external service. No changes to other pages are required.

Suggested project title: "Sentinel AI — Diagnostic intelligent d’incidents".
Suggested description: "Prototype AIOps qui détecte les anomalies, corrèle métriques et logs, classe les causes probables et recommande des vérifications. Trois scénarios reproductibles et une architecture d'analyse LLM optionnelle."

## Optional real LLM analysis (private API)

Configure OPENAI_API_KEY, OPENAI_MODEL (an available model ID for your account), and a strong SENTINEL_ADMIN_TOKEN as server-side environment variables (never NEXT_PUBLIC). Start the server and call:
```sh
curl -X POST http://localhost:3000/api/llm/sql -H "Authorization: Bearer $SENTINEL_ADMIN_TOKEN"
```
Other scenario IDs: queue, cache. Live calls incur provider charges. The endpoint rejects missing configuration and invalid tokens, limits concurrent calls and enforces a ten-second cooldown; it only accepts predefined synthetic scenarios. Keep it private; production deployment needs robust identity, per-user budgets, a distributed rate limiter, HTTPS, and abuse protection. No secrets go to the browser. Actual LLM synthesis has not been tested against a paid API.

GET /api/analyze/sql returns the deterministic analysis without model fees. GET /health shows configuration availability only.

## Roadmap (not implemented)

- Ingest actual OpenTelemetry metrics, traces and structured logs, with redaction, retention and authorization.
- Persist time series and incident data, use a queue for async jobs, establish baseline per environment.
- Evaluate against labeled historical incidents; compare detection precision, recall and time-to-detect; evaluate causal ranking independently.
- Add a private authenticated UI for live LLM analysis with evidence citations and human review.
- CI/CD, container deployment, production SLOs and instrumentation.

# V2 — Real incident laboratory / Laboratoire d'incidents mesurés

The V1 offline synthetic demo remains available. V2 executes actual requests across five isolated Node.js HTTP processes (Node 24+) and measures durations, query plans, queue delays, cache outcomes, errors, distributed traces and structured events. Data and workload are artificial, but the infrastructure behavior and measurements are real. No real ExtraPilot environment is connected. SQLite (not PostgreSQL) is used for portability; the cache and worker are in-process implementations (not Redis).

## Run the lab

```sh
npm test                    # V1 and V2, including actual local processes
npm run lab                 # private local web UI at http://127.0.0.1:3001
npm run lab:run -- sql       # full captured report to stdout (also cache, queue, healthy)
npm run lab:evaluate -- 3    # repeat all four cases 3 times
npm run lab:evaluate -- 3 --capture && npm run lab:build # regenerate measured offline replay
```

The local runner reserves ports 4100–4104; don't run two runners simultaneously. No npm dependencies are needed. Node's SQLite API is built in. The lab stays on loopback by default. The dashboard can replay measured captures from `lab/captures` or execute fresh ones. The portfolio version is replay-only: `public/sentinel-ai-lab.html`. To use the original V1, run `npm start`.

## Architecture

```mermaid
flowchart TD
  G[Gateway] --> A[API]
  A --> D[SQLite]
  A --> C[Cache]
  C --> D
  A --> W[Worker]
  G & A & D & C & W --> T[Telemetry snapshots]
  T --> R[Root cause detector]
  T --> L[Read-only LLM agent]
```

Experiments: warm up, capture baseline (4 batches of 4 concurrent requests), inject one predefined fault, capture another 4 batches, compare. SQL changes from an indexable predicate to `org+0=?`, which forces scanning/sorting a 160,000-row table. Cache fault bypasses stored results; additional SQL queries really run. Worker fault increases asynchronous job processing duration, creating observable queue wait. The healthy case injects nothing. None of these experiments touches external infrastructure. The detector only sees records; the expected answer is used separately by the evaluation. The detector uses known signatures (rules), not a learned model, and may abstain. See `lab/captures/evaluation.json` for actual small-sample evaluation; this is not a production or LLM benchmark.

## Docker and telemetry (optional)

```sh
docker compose up --build
# UI: http://127.0.0.1:3001 ; Prometheus: http://127.0.0.1:9090
docker compose logs collector
docker compose down
```

Each role exposes Prometheus counters at `/metrics`, including cumulative request duration, requests, errors, instantaneous queue depth. PromQL example: `rate(sentinel_requests_total[1m])`. W3C-style trace context propagates across all HTTP calls. The runner optionally exports measured spans to an OTLP/HTTP JSON receiver (`OTLP_TRACES_URL`; Compose config uses an OpenTelemetry Collector debug exporter). This is manual minimal instrumentation, not the OpenTelemetry SDK. The local execution path is tested; Docker/Prometheus/Collector runtime was not available in the development environment, so their configuration requires a real Docker check. Only the local UI and Prometheus ports are published; do not expose the lab or internal control routes to the internet.

## Real LLM investigation (optional, local only)

Set `OPENAI_API_KEY`, `OPENAI_MODEL` and a long random `SENTINEL_ADMIN_TOKEN` in your environment (or a local `.env` for `docker compose`). Never commit your API key. Start the lab, run an experiment, and enter the admin token in the local UI, then click **Lancer l'enquête IA**. An actual Responses API call uses tool calling: `compare_metrics`, `inspect_spans`, `inspect_trace`. The model is not passed the injected scenario or expected cause. It chooses read-only tools, and the UI displays each call and returned evidence. Server limits: 5 model rounds, 20 tool calls, 90 seconds, one run at once, 15-second cooldown. The agent cannot run arbitrary commands, modify infrastructure or execute fixes. Provider usage is billed separately. Mock-provider test validates tool-call roundtrip; no real API call has been made without credentials. A model's claims still require human validation.

## Reproducibility and limitations

Measured captures are from these controlled experiments; timestamps and performance vary by machine, and they contain no real users. The p95 is illustrative with only 16 requests per phase. The trace exporter is optional. No database persistence, production CI/CD, authentication for multi-user workloads, distributed rate limiting, or automated remediation is claimed. Next improvements: test Docker/OTLP in CI, PostgreSQL and Redis adapters, larger fault benchmark with unknown combinations, and authenticated hosted LLM demo with cost limits.

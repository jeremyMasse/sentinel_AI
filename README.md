# Sentinel AI — AIOps incident intelligence (prototype)

An independent portfolio project by Jérémy Massé. Three synthetic incidents, an actual robust statistical detector (median/MAD, 2 consecutive samples above threshold), evidence-based root-cause ranking and an optional local Ollama agent in the V2 lab. The demo never connects to real ExtraPilot services.

## Start

Requires Node.js 20+. No npm dependencies.
```sh
npm run build
npm test
npm start
```
Open http://localhost:3000. Alternatively open public/sentinel-ai.html directly; it is fully self-contained and works offline.

## Architecture

Synthetic telemetry → robust anomaly detector → temporal/dependency correlation → ranked causal hypotheses + playbook suggestions → human validation.

The scores are heuristics, not calibrated probabilities. Synthetic data is deterministic to enable reproducible tests. This is not a production observability system.

## Portfolio integration (Next.js)

Copy public/sentinel-ai.html to your Next.js project's public/sentinel-ai.html. Add a link to /sentinel-ai.html in your existing "Projets clés" section, or create a dedicated project detail page. Deploy through your normal pipeline. The static demo is entirely client-side, with no paid API or external service. No changes to other pages are required.

Suggested project title: "Sentinel AI — Diagnostic intelligent d’incidents".
Suggested description: "Prototype AIOps qui détecte les anomalies, corrèle métriques et logs, classe les causes probables et recommande des vérifications. Trois scénarios reproductibles et une architecture d'analyse LLM optionnelle."

## No model required

`GET /api/analyze/sql` returns the deterministic analysis without model fees. `GET /health` reports the status. The V1 paid provider endpoint was removed; the V2 optional local Ollama agent is described below.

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

## Optional local AI — Ollama (no external API key)

By default, `npm run lab` uses only the measured diagnostic engine. It does not call an AI model or require any API key. The public portfolio replay is also fully independent of AI services.

To add a free local model, install [Ollama](https://ollama.com/download) and start it. Download a tool-capable model (Qwen3 4B is a reasonable starting point; disk, RAM and speed depend on your computer):

```sh
ollama pull qwen3:4b
# macOS / Linux
OLLAMA_MODEL=qwen3:4b npm run lab
```

On Windows PowerShell, use `$env:OLLAMA_MODEL = 'qwen3:4b'; npm run lab`. The model is disabled until explicitly selected. Open http://127.0.0.1:3001, run an experiment, and click **Lancer l'enquête IA**. No API key or account with a paid model provider is needed for local inference. Optionally set `SENTINEL_ADMIN_TOKEN` to require a local admin token.

For Docker, the optional `local-ai` profile runs Ollama in its own local container, without publishing its port:

```sh
docker compose --profile local-ai up -d --build
docker compose exec ollama ollama pull qwen3:4b
# Set OLLAMA_MODEL=qwen3:4b in a local .env, then recreate the lab service:
docker compose --profile local-ai up -d --force-recreate lab
```

Native local Ollama has a default endpoint at `http://127.0.0.1:11434`; this project also accepts the Docker service `http://ollama:11434`. Remote URLs and cloud model names are rejected and redirects are disabled. Keep Ollama in local-only mode (`OLLAMA_NO_CLOUD=1`, see [Ollama FAQ](https://docs.ollama.com/faq)). The agent uses Ollama's native `/api/chat` tool calling: `compare_metrics`, `inspect_spans`, `inspect_trace`. It never receives the expected root cause; tool calls and responses are recorded. Limits: 5 model rounds, 20 tool calls, 180 seconds, one run at once, 15-second cooldown. No arbitrary commands or automated remediation. The deterministic diagnostic remains usable even if Ollama is unavailable or unable to finish. The integration was tested against a mock daemon, not an actual downloaded model. Local model inference uses your own hardware and electricity; it is not hosted for visitors by Vercel.

## Reproducibility and limitations

Measured captures are from these controlled experiments; timestamps and performance vary by machine, and they contain no real users. The p95 is illustrative with only 16 requests per phase. The trace exporter is optional. No database persistence, production CI/CD, authentication for multi-user workloads, distributed rate limiting, or automated remediation is claimed. Next improvements: test Docker/OTLP in CI, PostgreSQL and Redis adapters, larger fault benchmark with unknown combinations, and larger local LLM evaluation against real incident traces.

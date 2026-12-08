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

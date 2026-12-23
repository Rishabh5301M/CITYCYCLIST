# CityCyclist

**Every ride deserves a better route.**

CityCyclist is a multi-objective cycling route planning and urban mobility intelligence web application built for the **UrbanForge hackathon**. Instead of optimizing solely for shortest travel time, CityCyclist calculates real trade-offs between cycling duration, estimated inhaled air-pollution dose (bridging physical cycling power to minute ventilation), elevation/effort, road safety suitability, solar shade, and weather conditions — powered by a custom Binary Min-Heap multi-objective A* engine running inside a Web Worker.

---

## Pages & Architecture

| Page | Route | Purpose |
| --- | --- | --- |
| **Landing** | `/` | Interactive live multi-route preview, 3 core dimensions, engine pipeline, live city conditions strip, 3 demo launchers, transparency table |
| **Route Planner** | `/planner` | Interactive MapLibre GL workspace, 10 profile presets, 7 live objective weight sliders, multi-stop waypoints, round-trip loops, C2/C3 layers, C4 crowdsourced hazard reports, Module F POIs, bottom Analytics & Environmental Replay drawer, GPX/GeoJSON/Report exports |
| **Route Comparison** | `/compare` | Side-by-side matrix, dual-axis & sensitivity-range bar charts, interactive 5-objective Pareto Frontier explorer, Module B5 Departure-Time Planner, Smart Detour calculator |
| **Environmental Explorer** | `/environment` | City-scale 48 h (`pastDays=1` + forecast) Open-Meteo CAMS & weather timeline, pollutant tabs, OSM corridor proxy map, OpenAQ v3 measured stations & gap audit |
| **City Insights** | `/insights` | Personal riding analytics (H1), environmental impact & illustrative CO₂ displacement (H2), and 3-city Urban Mobility Intelligence with Turf.js 0.4 km hex-grid gap analysis (H3) |
| **Saved Journeys** | `/saved` | Starred routes (inline rename/tags, real SVG sparkline, GPX/GeoJSON/Report exports), 25-entry auto-deduped history, saved destinations quick-fill, rider/accessibility defaults & units |
| **Methodology** | `/methodology` | Full equations, dataset/API matrix, limitations, licensing, UrbanForge AI-assistance disclosure, and live System Self-Check |
| **Engine Diagnostics** | `/diagnostics` | Relocated verification sandboxes (Data Pipeline Live Check, Modules D/B/C/E/A) |

---

## Engines (Modules A–H)

- **Module A (`src/lib/routing/`)** — Precomputed typed buffers, largest strongly connected component snapping, Binary Min-Heap A*, round-trip loop generator, strict 5-objective Pareto filter, Smart Detours, Web Worker client.
- **Module B (`src/lib/engines/pollution.ts`)** — 3-layer hybrid PM2.5 (CAMS ~45 km modelled + OSM microenvironment heuristic + OpenAQ v3 IDW calibration), minute ventilation ($V_E$) inhaled dose with estimated exposure sensitivity ranges, India NAQI split helper, B5 departure-window scorer.
- **Module C (`src/lib/engines/safety.ts`, `src/lib/persistence/hazard-utils.ts`)** — Edge suitability score (`0–100`) with dynamic dusk/night lighting penalty, C3 intersection complexity detector, C4 crowdsourced hazard validation & expiry lifecycle.
- **Module D (`src/lib/engines/effort.ts`)** — Triangular distance-weighted elevation smoothing (over GLO-90 ~200 m grid), physics cycling power model (`P_gravity + P_rolling + P_aero + P_accel`) with separate e-bike motor assist watts, difficulty score (`1–10`).
- **Module E (`src/lib/engines/thermal.ts`)** — Pure-TS NOAA/Spencer solar position, headwind/tailwind/crosswind projection, urban canyon shade heuristic, heat-hotspot & wet-road risk flags, weather alerts.
- **Module F (`src/lib/planner/poi-filter.ts`)** — Turf.js spatial filtering (`500 m`, `1 km`, along route `<= 100 m`, `5 min cycling` dynamic radius) over real OSM POIs.
- **Module G (`src/lib/persistence/preferences.ts`, `src/lib/export/`)** — Rider/accessibility defaults, destinations CRUD, 25-entry history, standards-compliant GPX 1.1, GeoJSON `FeatureCollection`, printable HTML/Markdown/JSON Trip Reports.
- **Module H (`src/lib/analytics/city-insights.ts`)** — Personal analytics, impact summary, Turf.js hex-grid city cycling intelligence & Readiness Score (`0–100`).
- **Grounded AI Assistant (`/api/ai/assistant`)** — Optional `GEMINI_API_KEY` or `OPENAI_API_KEY` tool-calling mode, plus zero-key local deterministic intent parser fallback.

---

## Pre-Cached Demo City Corridors

- **New Delhi** (`delhi`) — Connaught Place ↔ India Gate ↔ Lodhi Gardens (`INDIA_NAQI` derived note)
- **San Francisco** (`san-francisco`) — Embarcadero / Market St ↔ Alamo Square (`US_EPA`)
- **Bengaluru** (`bengaluru`) — Cubbon Park ↔ MG Road ↔ Indiranagar (`INDIA_NAQI` derived note)

---

## Local Setup

```bash
cp .env.example .env.local
npm install        # Windows PowerShell: npm.cmd install
npm run dev        # Windows PowerShell: npm.cmd run dev
```

Rebuild real OSM corridor fixtures & environmental cache snapshots if needed:

```bash
npm run data:build
```

## Optional Environment Variables (Vercel / `.env.local`)

The app runs cleanly with **zero database or LLM env vars**:

| Variable | Scope | Effect when set |
| --- | --- | --- |
| `OPENAQ_API_KEY` | Server-only | **Required for live OpenAQ v3 measured stations** (`X-API-Key` header, never exposed to client). Without it, `/api/stations` returns `unconfigured` and CityCyclist uses Open-Meteo CAMS `modelled` fallback. |
| `GEMINI_API_KEY` | Server-only | Activates Gemini 2.0 Flash grounded tool-calling in `/api/ai/assistant`. |
| `OPENAI_API_KEY` | Server-only | Activates OpenAI `gpt-4o-mini` grounded tool-calling if `GEMINI_API_KEY` is unset. Without either key, runs local deterministic intent parser. |
| `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` | Server/Client | Activates optional Supabase PostgreSQL/PostGIS persistence adapter (`docs/supabase-schema.sql`) instead of default `localStorage`. |
| `NEXT_PUBLIC_MAP_STYLE_DARK` / `NEXT_PUBLIC_MAP_STYLE_LIGHT` | Public | Overrides default OpenFreeMap Dark/Positron vector styles. |

---

## Verification Commands

```bash
npm run typecheck   # Strict TypeScript (strict + noUncheckedIndexedAccess)
npm test            # Vitest unit tests
npm run build       # Production Next.js build
```

Playwright E2E smoke suite (`playwright.config.ts`, `e2e/citycyclist.spec.ts`) is included and excluded from `tsc` until Playwright is installed:

```bash
npm install -D @playwright/test
npx playwright install chromium
npx playwright test
```

---

## UrbanForge Judging-Rubric Alignment

- **Technical Depth:** Custom Binary Min-Heap multi-objective A* in Web Worker, 5-objective Pareto filtering, physics power + physiological inhaled dose model, pure-TS NOAA solar geometry, Turf.js hex-grid aggregation.
- **Data Integrity & Transparency:** Zero `Math.random()` telemetry, zero fake routes; every metric carries explicit `measured | modelled | estimated | cached | unknown` provenance tags with honest caveats.
- **Real-World Impact:** Empowers urban cyclists to balance time, air quality, hills, shade, and road infrastructure across Delhi, San Francisco, and Bengaluru, plus provides planners a Turf.js infrastructure/monitoring gap view.
- **Resilience & Zero-Friction UX:** Runs with zero database or LLM keys required, degrades gracefully across API outages via cached snapshots, no login walls.

---

## Data Licensing & AI-Assistance Disclosure

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (**ODbL 1.0**)
- Vector tile styles © [OpenFreeMap](https://openfreemap.org) / [CARTO](https://carto.com/attributions)
- Weather, elevation (GLO-90), and atmospheric forecasts (CAMS ~45 km): [Open-Meteo](https://open-meteo.com) (**CC BY 4.0**)
- Ground air quality observations: [OpenAQ v3](https://openaq.org) (station-specific open licenses)
- **Disclaimers:** Prototype — **not medical advice**. Estimated safety scores are suitability indices, not validated crash probabilities. Illustrative CO₂ displacement uses assumed emission factors (~170 g/km car, ~65 g/km two-wheeler), not audited carbon offsets.
- **AI-Assistance Disclosure:** AI coding tools assisted with architecture scaffolding, UI drafting, and test creation during the hackathon build. Deterministic equations, routing logic, and strict TypeScript/Vitest checks verify all runtime outputs.

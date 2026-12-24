# CityCyclist

**Every ride deserves a better route.**

CityCyclist is a multi-objective cycling route planning and urban mobility intelligence web application built for the **UrbanForge hackathon**. Instead of optimizing solely for shortest travel time, CityCyclist calculates real trade-offs between cycling duration, estimated inhaled air-pollution dose (bridging physical cycling power to minute ventilation), elevation/effort, road safety suitability, solar shade, and weather conditions — powered by a custom Binary Min-Heap multi-objective A* engine running inside a Web Worker.

---

## Pages & Architecture

| Page | Route | Purpose |
| --- | --- | --- |
| **Landing** | `/` | Floating Journey Composer, interactive MapLibre preview, live city conditions, 3 demo corridor shortcuts, provenance overview |
| **Route Planner** | `/planner` | Interactive MapLibre GL workspace, profile presets (`Balanced`, `Fastest`, `Lowest Exposure`, `Flattest`, `Safest`, `Low-Arterial-Preference`), 7 objective weight sliders, multi-stop waypoints, round-trip loops, safety/infra layers, hazard reports, nearby POIs, collapsible analytics & replay drawer, GPX/GeoJSON/Report exports |
| **Route Comparison** | `/compare` | Summary KPIs, 6-metric cards, elevated 5-objective Pareto Frontier explorer, comparison bar charts, collapsible 19-metric matrix, Departure-Time Planner, Smart Detour calculator |
| **Environmental Explorer** | `/environment` | Under **Explore ▾ → Air & Weather**: Air Quality, Weather & Heat, and Monitoring Stations tabs, 48 h Open-Meteo CAMS & weather timeline, OSM corridor proxy map, OpenAQ v3 6-state station status |
| **City Insights** | `/insights` | Under **Explore ▾ → City Insights**: My Trips analytics, Environmental Impact & illustrative CO₂ displacement, and City Infrastructure Turf.js 0.4 km hex-grid gap analysis |
| **Saved Journeys** | `/saved` | Starred routes (search/filter/sort, multi-select compare, mini SVG sparkline, `ActionMenu` GPX/GeoJSON/Report exports), 25-entry history, saved places, 2-column Rider Profile |
| **Methodology** | `/methodology` | Under **More ▾ → Methodology**: 2-column documentation, sticky TOC, dataset/API matrix, expandable 6-model equations, visible Known Limitations, `#credits` & `#help` anchors |
| **Engine Diagnostics** | `/diagnostics` | Under **More ▾ → Engine Diagnostics**: Live System Self-Check (`Operational`/`Degraded`/`Unavailable`), OpenAQ v3 6-state enum, `legacyFixtureWarning`, sanitized JSON snapshot export, collapsible sandboxes |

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
> **Why 3 corridors?** Environmental telemetry (Open-Meteo CAMS/weather/elevation, OpenAQ v3, MapLibre tiles) works worldwide. Custom Web Worker A\* and 5-objective Pareto routing use pre-processed high-precision corridor graphs (~9k–12k edges each) to keep client-side recomputation instant and free-tier reliable, expandable to new cities via Geofabrik `.osm.pbf` extracts (`npm run data:build`) plus `/api/external-route`.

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
| `NEXT_PUBLIC_MAP_STYLE_LIGHT` / `NEXT_PUBLIC_MAP_STYLE_DARK` | Public | Overrides default `OpenFreeMap Liberty` (light) / `OpenFreeMap Fiord` (dark) vector styles (`CyclOSM` bike-lane overlay toggles in the planner). |
| `NEXT_PUBLIC_CARTO_KEY` | Public | Optional free CARTO basemap key to enable `CARTO Voyager` as a light-mode fallback. |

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
- **PWA Shell Scope:** Lightweight installable app shell (`src/app/manifest.ts`, `public/sw.js`) caching static Next.js assets in production while explicitly bypassing `/api/*` so live telemetry is never served stale. Offline street routing and background GPS tracking are intentionally out of scope.

---

## Data Licensing & AI-Assistance Disclosure

- Map data © OpenStreetMap contributors (ODbL 1.0)
- Vector & cycling tile styles © OpenFreeMap / CyclOSM (CC BY-SA 2.0) / CARTO
- Weather, elevation (GLO-90), and atmospheric forecasts (CAMS ~45 km): Open-Meteo (CC BY 4.0)
- Ground air quality observations: OpenAQ v3 (station-specific open licenses)

**Disclaimers:** Prototype — not medical advice. Estimated safety scores are suitability indices, not validated crash probabilities. Illustrative CO₂ displacement uses assumed emission factors (~170 g/km car, ~65 g/km two-wheeler), not audited carbon offsets.

**AI-Assistance Disclosure:** AI coding tools assisted with architecture scaffolding, UI drafting, and test creation during the hackathon build. Deterministic equations, routing logic, and strict TypeScript/Vitest checks verify all runtime outputs.

---

© 2026 CityCyclist · Developed by **Rishabh Ghosh** & **Jaideep Tripathy** for UrbanForge 2026.

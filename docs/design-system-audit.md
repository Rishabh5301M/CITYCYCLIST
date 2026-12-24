# CityCyclist — Repository Audit, Bug Verification & Design-System Baseline

**Audit Date:** 2026-12-24  
**Target Redesign:** Calm, light-first **Natural Teal** urban mobility intelligence product (Prompts 2–12)  
**Submission Target:** UrbanForge 2026 (December 29, 2026, 1:30 AM IST)  
**Scope:** Strictly read-only audit; zero application source files modified.

---

## 1. Route, API & Component Inventory

### 1.1 App Router Pages (`src/app/**/page.tsx`)
| Route | File | Purpose |
| --- | --- | --- |
| `/` | `src/app/page.tsx` | Landing page (hero, interactive corridor preview, 3 dimensions, pipeline, live city strip, demo launchers, transparency matrix) |
| `/planner` | `src/app/planner/page.tsx` | Main MapLibre GL route planner workspace |
| `/compare` | `src/app/compare/page.tsx` | Side-by-side comparison matrix, bar/radar charts, Pareto explorer, departure-time planner, smart detours |
| `/environment` | `src/app/environment/page.tsx` | Environmental explorer (48 h Open-Meteo timeline, MapLibre corridor proxy, OpenAQ stations) |
| `/insights` | `src/app/insights/page.tsx` | Personal analytics (H1), environmental impact (H2), Turf.js hex-grid city intelligence (H3) |
| `/saved` | `src/app/saved/page.tsx` | Saved journeys, 25-entry recent history, saved destinations, rider profile & accessibility defaults |
| `/methodology` | `src/app/methodology/page.tsx` | Dataset/API matrix, equations, limitations, licensing, live System Self-Check |
| `/diagnostics` | `src/app/diagnostics/page.tsx` | **Extra route** (relocated Prompts 1–4 verification sandboxes: Data Pipeline, D/B, C/E, A) |

- **Layout:** `src/app/layout.tsx` (loads `Inter`, injects `THEME_INIT_SCRIPT`, wraps children in `AppShell`).
- **Missing App Router boundary files:** No `loading.tsx`, `error.tsx`, `not-found.tsx`, `manifest.ts`, or service worker files exist.

### 1.2 API Route Handlers (`src/app/api/**/route.ts`)
| Endpoint | File | Purpose |
| --- | --- | --- |
| `POST /api/ai/assistant` | `src/app/api/ai/assistant/route.ts` | Grounded AI assistant (Gemini/OpenAI tool-calling or deterministic fallback) |
| `GET /api/environment` | `src/app/api/environment/route.ts` | Open-Meteo Air Quality (CAMS) + Weather proxy with `public/data/env-cache/*.json` fallback |
| `GET /api/external-route` | `src/app/api/external-route/route.ts` | OSRM external corridor fallback for `global` city mode |
| `GET /api/geocode` | `src/app/api/geocode/route.ts` | Nominatim geocoding proxy with rate limiting & User-Agent |
| `GET /api/graph` | `src/app/api/graph/route.ts` | Serves pre-cached `public/data/cities/*.json` fixtures |
| `GET /api/stations` | `src/app/api/stations/route.ts` | OpenAQ v3 ground-station proxy (`X-API-Key` server-side) |

### 1.3 Component Tree Mapping (`src/components/**`)
- **Shell & Shared:** `layout/app-shell.tsx`, `layout/route-placeholder.tsx` (unused stub from Prompt 5), `theme-toggle.tsx`, `provenance-badge.tsx`, `ai/assistant-drawer.tsx` (mounted on `/planner`, `/compare`, `/saved`).
- **UI Primitives (`src/components/ui/`):** `badge.tsx`, `button.tsx`, `card.tsx`, `separator.tsx`.
- **Landing (`/`):** `landing/hero-route-preview.tsx`, `landing/live-city-strip.tsx`, `landing/demo-city-launchers.tsx`.
- **Planner (`/planner`):** `planner/planner-workspace.tsx`, `planner/planner-sidebar.tsx`, `planner/planner-map.tsx`, `planner/context-panel.tsx`, `planner/layers-drawer.tsx`, `planner/poi-panel.tsx`, `planner/hazard-report-modal.tsx`, `planner/analytics-drawer.tsx`.
- **Compare (`/compare`):** `compare/compare-workspace.tsx`, `compare/comparison-matrix.tsx`, `compare/pareto-explorer.tsx`, `compare/departure-planner.tsx`, `compare/smart-detour-panel.tsx`.
- **Environment (`/environment`):** `environment/environment-workspace.tsx`, `environment/environment-map.tsx`.
- **Insights (`/insights`):** `insights/insights-workspace.tsx`, `insights/insights-hex-map.tsx`.
- **Saved (`/saved`):** `saved/saved-workspace.tsx`.
- **Methodology (`/methodology`):** `methodology/methodology-view.tsx`.
- **Diagnostics (`/diagnostics`):** `data-pipeline-live-check.tsx`, `engine-physics-sandbox.tsx`, `safety-thermal-sandbox.tsx`, `routing-pareto-sandbox.tsx`.

---

## 2. Design System & Visual Token Inventory

- **Tailwind Version:** `tailwindcss@^3.4.19` (`tailwind.config.ts`, `postcss.config.mjs`).
- **Font Loading:** `Inter` via `next/font/google` in `src/app/layout.tsx:2,7-11` (`variable: '--font-inter'`), bound to `font-sans` in `tailwind.config.ts:20`.
- **Theme Switching:** Dark-first `:root` tokens in `src/app/globals.css:10-65`; `.light` class toggled on `<html>` via inline `<script>` (`THEME_INIT_SCRIPT` in `src/app/layout.tsx:20`, key `citycyclist:v1:theme`) and `ThemeToggle` (`src/components/theme-toggle.tsx`).
- **Current CSS Hexes (`src/app/globals.css:10-90`):**
  - Dark default: Canvas `#070b14`, Surface `#0e1626`, Elevated `#141f35`, Border `#1f2e4a`, Strong `#2c4166`, Text Primary `#f1f5f9`, Secondary `#94a3b8`, Muted `#64748b`, Accent `#00e5ff` / `#22d3ee`.
  - Light (`.light`): Canvas `#f8fafc`, Surface `#ffffff`, Elevated `#f1f5f9`, Border `#e2e8f0`, Text Primary `#0f172a`, Secondary `#475569`, Muted `#64748b`, Accent `#0891b2` / `#06b6d4`.
  - Route tokens (`globals.css:23-29`, `tailwind.config.ts:35-42`): Fastest `#f97316`, Cleanest `#22c55e`, Flattest `#a855f7`, Safest `#3b82f6`, Balanced `#06b6d4`, Coolest `#14b8a6`.
- **Libraries:** `lucide-react@^0.487.0` (icons), `recharts@^2.15.3` (charts), `maplibre-gl@^5.3.0` (maps), `@turf/turf@^7.2.0` (GIS), `framer-motion@^12.6.2` (`MotionConfig` in `app-shell.tsx`), `zod@^3.24.2`.
- **Unused Radix/UI Dependencies in `package.json`:** `@radix-ui/react-dialog`, `react-dropdown-menu`, `react-label`, `react-select`, `react-separator`, `react-slider`, `react-switch`, `react-tabs`, `react-tooltip` are installed (only `react-slot` / `class-variance-authority` are used by `src/components/ui/*`). Native HTML `<select>`, `<input type="range">`, and custom `div` modals/popovers are used instead.
- **Visual Noise / Floor Issues:**
  - `Sparkles` icon in `src/components/ai/assistant-drawer.tsx:4,143`.
  - `animate-pulse` in `compare-workspace.tsx:284-285` and `data-pipeline-live-check.tsx:328,394,450`.
  - `backdrop-blur` on `app-shell.tsx:66`, `planner-map.tsx` overlays (`1134,1240,1278,1296,1327,1354,1370,1417`), `layers-drawer.tsx:31`, `poi-panel.tsx:40`, `environment-map.tsx:283,290,310`, `insights-hex-map.tsx:228,233`.
  - Sub-`11px` text (`text-[9px]` / `text-[10px]`) appears extensively across `assistant-drawer.tsx`, `comparison-matrix.tsx`, `environment-workspace.tsx`, `saved-workspace.tsx`, `planner/context-panel.tsx`, `poi-panel.tsx`, and `diagnostics` sandboxes.
  - Unused component: `src/components/layout/route-placeholder.tsx`.

---

## 3. Commit-State & Live-Screenshot Bug Verification

| Item | Status | Evidence (`file:line`) & Root Cause |
| --- | --- | --- |
| **`unslop` / `taste-copywriting` / P1 labels in tree** | **FIXED** (mostly) | `Cleanest`/`Quietest` user-facing labels replaced with `Lowest Exposure` and `Low-Arterial-Preference Route` in `constants.ts:176-239`, `pareto.ts:157-160`, `hero-route-preview.tsx:65`. `Sparkles` remains in `assistant-drawer.tsx:4,143`; `Page 7` eyebrow remains in `methodology-view.tsx:164`; `C2/C3`, `B3`, `D/B` labels remain in `layers-drawer.tsx:60`, `context-panel.tsx:354`, `diagnostics/page.tsx:11-12`. |
| **Homepage preview map (`/`) blank dark box** | **OPEN** | `src/components/landing/hero-route-preview.tsx:297-370` does **not** mount MapLibre GL; it renders an inline `<svg>` over `bg-[#060A12]` (`hero-route-preview.tsx:296`) with faint `#1C2B45` street lines and route `<polyline>`s, so no basemap tiles exist. |
| **`/compare` Radar tooltip showing `0`** | **OPEN** | `src/lib/compare/helpers.ts:276-306` (`buildNormalizedRadarData`) maps `Speed`, `Clean Air`, `Flatness`, `Safety`, `Shade` via `normalizedScores.* * 100`. On high-PM2.5 cities like Delhi (`avgPm25UgM3 > pm25CeilingUgM3`), `cleanAirNorm` clamps to `0` (`explain.ts:452-455`), and Recharts `RadarChart` (`comparison-matrix.tsx:532-546`) lacks a `PolarRadiusAxis domain={[0, 100]}` and custom formatter/axis key disambiguation. |
| **`/environment` tab/snapshot mismatch & pale yellow text** | **OPEN** | `src/components/environment/environment-workspace.tsx:371-400` hardcodes `CAMS PM2.5` and `Forecast Indicator (Proxy)` inside `Current Snapshot` regardless of selected `metric` tab (`pm10`, `no2`, `o3`, `co`, `aqi`, `heat`, `wind`). Line `623` uses `text-amber-300` (`Building proxy: ...`), which has low contrast on light mode cards. |
| **`/insights` sample-trip duplication (`3 -> 15 -> 27`)** | **OPEN** | `src/components/insights/insights-workspace.tsx:153-162` (`handleLoadSample`) calls `buildSampleDemoTrips()` and saves all 12 journeys via `repo.saveJourney(s)` on every click without checking/clearing existing `sample-demo` journeys or deduplicating IDs. |
| **`/planner` clutter sources** | **OPEN** | Permanent 3-column desktop grid `lg:grid-cols-[360px_minmax(0,1fr)_292px]` (`planner-workspace.tsx:926`) locks a 292 px right rail (`ContextPanel`). `LayersDrawer` (`layers-drawer.tsx:31`) and `PoiPanel` (`poi-panel.tsx:40`) use `bg-surface/95 backdrop-blur-md`; `banners` stack at top-left (`planner-map.tsx:1276-1290`) and can overlap top-left drawers/controls during Avoid Zone drawing. |
| **`/saved` card bloat & `Rider Profile` width** | **OPEN** | Each journey card (`saved-workspace.tsx:640-755`) renders city/profile badges, `#tag` pills, 4-metric grid, 5 action buttons (`Open in Planner`, `Compare`, `GPX`, `GeoJSON`, `Report`), plus 3 icon buttons (`Copy`, `Edit`, `Delete`). `Rider Profile` tab (`saved-workspace.tsx:1062`) uses `max-w-2xl`, leaving unused horizontal space on desktop. |
| **`/methodology` vs `/diagnostics` split** | **OPEN** | `Live System Self-Check` is mounted inside `/methodology` (`methodology-view.tsx:98-159, 174-224`), while `/diagnostics` (`src/app/diagnostics/page.tsx`) still renders the 4 Prompt 1–4 sandboxes. |

---

## 4. P0 & P1 Scientific/Correctness Status Matrix

| Check | Status | Code Evidence (`file:line`) |
| --- | --- | --- |
| **P0-1 Missing weather/safety `Unknown` defaults** | **FIXED** | `thermal.ts:154-160` (`classifyHeatStress`) returns `level: 'Unknown'` for `null`/`undefined`/`NaN`; `thermal.ts:346-360` (`classifyWetRoadRisk`) returns `'unknown'` when both `precipitationMm` and `precipitationProbabilityPct` are missing; `thermal.ts:227-230` (`computeUvGuidance`) returns `effectiveUvIndex: null`. |
| **P0-2 OpenAQ v3 auth & status codes** | **FIXED** | `stations-service.ts:43-120` sends `'X-API-Key': apiKey` server-side and returns distinct `statusCode` values: `unconfigured`, `auth_error` (401/403), `rate_limited` (429), `upstream_error`, `ok_empty`, `available`. `.env.example:15-17` and `README.md:72` state `OPENAQ_API_KEY` is required for live stations. |
| **P0-3 CPCB PM2.5 vs Forecast separation** | **FIXED** | `pollution.ts` (`evaluateIndiaNaqiSplit`, `computeObservedCpcbPm25SubIndex`, `computeForecastPm25Indicator`) separates 24 h observed CPCB (`>= 16` valid hours, else `null`) from hourly modelled `Proxy — not official CPCB AQI` (`context-panel.tsx:346`, `environment-workspace.tsx:396`). |
| **P0-4 Hard graph-level access restrictions** | **PARTIAL** | `src/lib/routing/access.ts:57-126` (`classifyEdgeAccess`) properly hard-excludes `construction_closed`, `bicycle_no`, `access_restricted` (`private`/`no` without bicycle permission), `footway_unpermitted`, and models `bicycle_dismount` (`1.25 m/s`). **However**, sampled `public/data/cities/delhi.json` `EDGE_0` contains keys `id, from, to, distanceM, highway, surface, cycleway, lit, maxspeedKph, oneway, access, sharedPath, stairs, name, parkAdjacent, buildingDensityProxy, bearingDeg` — **`bicycle`, `foot`, and `construction` keys are absent** in the pre-cached fixture, so `footway` falls back to `legacyCyclewayPermit` (`access.ts:116-118`). |
| **P1-A Pollution labels & factor breakdown** | **FIXED** | Renamed to `Lowest Estimated Exposure` / `Lowest Exposure` (`constants.ts:176-181`); `evaluateRoutePollution` populates `factorBreakdown` (`pollution.ts:650-684`) with CAMS baseline, arterial/residential/cycleway/park adjustments, and OpenAQ residual. |
| **P1-B Sensitivity range** | **FIXED** | Renamed to `Estimated exposure sensitivity range` with `uncertainty.components` and non-CI `disclaimer` (`pollution.ts:604-642`). |
| **P1-C Unknown surface handling** | **FIXED** | `effort.ts:450-496` populates `surfaceConfidence` (`knownSurfacePct`, `unknownSurfacePct`, `unknownSurfaceDistanceM`, `assumedSurfaceLabel`, `assumedCrr`, `level`, `warning`). |
| **P1-D Low-arterial labelling** | **FIXED** | `constants.ts:224-229` uses `Low-Arterial-Preference Route` / `Low-Arterial` with OSM road-class caveat. |
| **Security Scope Check** | **FIXED** | `OPENAQ_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are read strictly in `src/lib/env.ts` (server-side) and never imported in `'use client'` files or prefixed with `NEXT_PUBLIC_`. |

---

## 5. Performance, GIS & PWA Audit

- **MapLibre Lifecycles:** Three separate MapLibre components exist (`planner-map.tsx`, `environment-map.tsx`, `insights-hex-map.tsx`), each mounted only on its own route (no duplicate simultaneous MapLibre instances on a single page). `planner-map.tsx` uses GPU GeoJSON sources/layers.
- **Recomputation & Memoization:** `planner-workspace.tsx` debounces slider weight recomputations and runs A* inside `src/workers/routing.worker.ts` via `worker-client.ts`.
- **POI Clustering:** `planner-map.tsx` renders filtered POIs via GeoJSON source; clustering can be enabled on the GeoJSON source if needed at city scale.
- **PWA Status:** Zero PWA files (`manifest.json`/`manifest.ts`, service worker, or offline app-shell caching) currently exist.
- **Heavy/Unused Dependencies:** 9 `@radix-ui/react-*` packages in `package.json` are unused in components; `framer-motion` is only used for `<MotionConfig>` in `app-shell.tsx` and minor transitions.

---

## 6. Migration Map for Prompts 2–12 & Interactive Control Catalog

### 6.1 Target Refined Natural Teal Baseline (Prompt 3 Reference)
- **Light (Default):** Canvas `#F5F7F5`, Card `#FFFFFF`, Subtle `#EDF2EF`, Border `#E1E9E4`, Primary `#0F766E` (hover `#115E59`, tint `#E6F3EF`), Text Primary `#172824`, Text Secondary `#52635C`, Muted `#5E6E67`, Unknown `#5B6561` on `#EFF1F0`.
- **Dark:** Canvas `#0F1614`, Card `#16201D`, Subtle `#1D2926`, Border `#293833`, Primary `#2DD4BF` / `#14B8A6`, Text Primary `#ECF2EF`, Secondary `#9EB0A8`.
- **Routes:** Fastest `#D18A38` (badge `#945810` on `#FDF3E7`), Lowest Exposure `#18866B` (badge `#11624F` on `#E6F3EF`), Flattest `#7967B8` (badge `#5A4896` on `#F2EFFA`), Safest `#3979B8` (badge `#265B8F` on `#ECF3FA`), Balanced `#596A63` (badge `#3E4D47` on `#EDF2EF`), plus distinct line dash patterns.
- **Typography & Scale:** `Inter` via `next/font/google`, `tabular-nums`, minimum `11px` floor, `8px` spacing scale (`4px` micro-steps).

### 6.2 Desktop (`1366x768`, `1440x900`, `1920x1080`) & Mobile (`360–412px`) Findings
1. `/planner` 3-column grid (`360px + 1fr + 292px`) leaves only ~48% viewport width for the map at `1366px`.
2. Mobile `/planner` places the map above a 3-tab switcher (`Controls | Routes | Weather & Data`), lacking a true bottom-sheet or `"Your ride"` review state.
3. Touch targets `h-7` (`28px`) in `planner-map.tsx` toolbar and `saved-workspace.tsx` card actions are below the `44px` mobile touch target guideline.
4. Comparison matrix (`comparison-matrix.tsx`) and Dataset matrix (`methodology-view.tsx`) rely on `min-w-[680px]` horizontal tables without mobile card alternatives.
5. `AppShell` header (`h-16`) uses 6 nav links + `ThemeToggle` + CTA button; collapses cleanly below `md`, though `max-w-7xl` constrains `/planner` differently from `max-w-[1600px]`.

### 6.3 Preserved Interactive Controls & E2E Selectors
- **Must-preserve callbacks:** Origin/destination `/api/geocode` search, swap, map-click placement, multi-stop waypoints, round-trip loop (`2–15 km` + compass bias), 10 profile presets, 7 objective weight sliders, avoid toggles & 2-click Avoid Zone rectangle, C2/C3 `LayersDrawer`, Module F `PoiPanel` spatial filters, C4 `HazardReportModal`, `AnalyticsDrawer` elevation/pollution scrub & replay, `/compare` Pareto click/axis selectors, B5 Departure-Time apply, Smart Detour simulate, `/insights` sample-trip load/clear, `/saved` CRUD + GPX/GeoJSON/HTML Report exports, `AssistantDrawer` tool actions, `ThemeToggle`, `/methodology` System Self-Check.
- **E2E Selectors (`e2e/citycyclist.spec.ts`):** Expects exact text matches for `'Plan cycling routes for air, effort, and safety'`, `'City Corridor'`, `'Side-by-Side Comparison Matrix'`, `'Air quality, weather, and stations'`, `'Riding stats and city infrastructure gaps'`, `'Saved Journeys'`, `'Scientific Model'`, button `'Tune'`, and label `'Clean Air weight'`.

---

## 7. Baseline Verification Outputs

- **`npm.cmd run typecheck`:** `0` errors (`TYPECHECK_EXIT=0`).
- **`npm.cmd test`:** `11` test files, `55/55` tests passed (`TEST_EXIT=0`).
- **`npm.cmd run build`:** Executed cleanly (see completion report for exact route summary).
- **`git status --short`:** Clean prior to adding `docs/design-system-audit.md`; `.env.local` is ignored/untracked.

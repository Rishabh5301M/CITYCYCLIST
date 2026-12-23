# CityCyclist — System Architecture

> Multi-objective cycling route planning and urban mobility intelligence web application built for the UrbanForge hackathon and deployed on Vercel.

---

## 1. Core Architectural Principles

1. **Zero fabricated telemetry.** No fake live metrics, no `Math.random()` sensor output, no unlabelled synthetic data, and no hardcoded route responses disguised as live computation.
2. **Mandatory data provenance.** Every environmental, elevation, safety, weather, shade, and routing metric carries a `DataProvenance` tag (`"measured" | "modelled" | "estimated" | "cached" | "unknown"`), source name, ISO-8601 timestamp, and freshness in seconds via `DataSourceMeta`.
3. **Server-side secrets only.** API keys (`OPENAQ_API_KEY`, `OPEN_METEO_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) remain strictly inside Next.js Route Handlers and server modules — never prefixed with `NEXT_PUBLIC_`.
4. **Open vector basemaps.** MapLibre GL styles are configured via environment variables defaulting to free open vector tiles (`tiles.openfreemap.org/styles/dark` and `/positron`, with CARTO Dark Matter / Positron GL fallback) carrying OpenStreetMap ODbL attribution. Heavy raster requests to `tile.openstreetmap.org` are prohibited.
5. **Decoupled, fault-tolerant engines.** Route graph computation is decoupled from environmental, elevation/effort, safety, and shade/weather engines so any single upstream outage degrades gracefully with an explicit confidence warning instead of crashing routing.
6. **Zero-config persistence.** A `CityCyclistRepository` interface defaults to browser `localStorage` and activates an optional server-side Supabase PostgreSQL/PostGIS adapter only when both `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are defined.

---

## 2. System Architecture & Data Flow

```mermaid
flowchart TD
    UI["Frontend (Next.js App Router + React 19 + MapLibre GL + Recharts)"]
    API["Next.js Route Handlers (Zod Validation, Rate Limit, Response Cache)"]

    subgraph Engines["Decoupled Domain Engines (src/lib/engines/)"]
        GRAPH["Graph / Routing Engine\n(OSM Overpass + Dijkstra/A* + Avoid Zones)"]
        ENV["Environment Engine\n(OpenAQ v3 + Open-Meteo CAMS / IDW Interpolation)"]
        EFFORT["Effort & Dose Engine\n(DEM Elevation + Physics Power + Minute Ventilation)"]
        SAFETY["Safety Engine\n(Infrastructure, Speed, Junctions, Active Hazards)"]
        SHADE["Shade & Weather Engine\n(Solar Azimuth/Elevation, Wind Vector, Canopy Proxy)"]
    end

    NORM["Normalization & Multi-Objective Scorer\n(Reference Bounds -> [0, 1] per Objective)"]
    PARETO["Pareto Frontier Filter & Route Explainer\n(Non-Dominated Set + Trade-Off Deltas)"]
    STORE["Persistence Repository\n(localStorage Default | Optional Supabase PostGIS)"]

    UI --> API
    UI --> STORE
    API --> STORE
    API --> GRAPH
    API --> ENV
    API --> EFFORT
    API --> SAFETY
    API --> SHADE

    GRAPH --> NORM
    ENV --> NORM
    EFFORT --> NORM
    SAFETY --> NORM
    SHADE --> NORM

    NORM --> PARETO
    PARETO --> API
    API --> UI
```

### Execution Lifecycle (Route Request)
1. **Input validation:** Route Handler validates city, waypoints, `RiderConfig`, departure ISO timestamp, `ObjectiveWeights`, and `AvoidZone[]` using Zod schemas.
2. **Base graph retrieval:** Fetches or loads cached `CityGraph` for the target city bounding box (OSM cycling network via Overpass).
3. **Parallel enrichment (fault-isolated via `Promise.allSettled`):**
   - `Env Engine` fetches OpenAQ v3 reference stations + Open-Meteo Air Quality (CAMS) hourly grid for PM2.5, PM10, NO2, O3, CO.
   - `Effort Engine` fetches elevation profiles (Open-Meteo Elevation / SRTM DEM) and computes segment grade, mechanical power (`powerWatts`), minute ventilation (`ventilationM3Min`), and inhaled PM2.5 dose (`inhaledDoseUg`).
   - `Safety Engine` scores protected lanes, surface type, posted speed limit, lighting at night, intersection conflict risk, and active non-expired `HazardReport` penalties.
   - `Shade & Weather Engine` computes wind headwind/tailwind component, apparent temperature, solar position, and estimated canopy shade fraction (`shadeFraction`).
4. **Profile-parameterized pathfinding:** Computes candidate routes across active profiles (`fastest`, `cleanest`, `flattest`, `safest`, `balanced`, `coolest`, etc.) plus any user-custom weights, applying hard/soft `AvoidZone` filters.
5. **Normalization & Pareto filtering:** Maps each route's raw totals to `[0, 1]` scores using `NORMALIZATION_REFS`, eliminates dominated paths for the Pareto frontier (keeping dominated ones tagged if transparency view is enabled), and builds `RouteExplanation` deltas vs. the fastest baseline.
6. **Confidence aggregation:** Computes `ConfidenceBreakdown` per domain with explicit warnings whenever any upstream engine returns cached, estimated, or unknown data.

---

## 3. Directory Layout (Covering Pages 1–7)

```text
CITYCYCLIST/
├── docs/
│   ├── ARCHITECTURE.md            # System design, data flow, licensing, degradation
│   └── supabase-schema.sql        # Optional PostgreSQL + PostGIS DDL & RLS
├── src/
│   ├── app/
│   │   ├── layout.tsx             # Root dark-first theme, Inter font, metadata
│   │   ├── globals.css            # Design system tokens & Tailwind directives
│   │   ├── page.tsx               # Page 1: `/` — Overview & city selector
│   │   ├── planner/page.tsx       # Page 2: `/planner` — Interactive MapLibre multi-objective planner
│   │   ├── compare/page.tsx       # Page 3: `/compare` — Pareto scatter, radar & side-by-side matrix
│   │   ├── environment/page.tsx   # Page 4: `/environment` — Stations, AQI layers & departure windows
│   │   ├── insights/page.tsx      # Page 5: `/insights` — Trip analytics, dose & CO2 avoided
│   │   ├── saved/page.tsx         # Page 6: `/saved` — Saved journeys, avoid zones & hazard reports
│   │   ├── methodology/page.tsx   # Page 7: `/methodology` — Formulas, provenance tiers & licensing
│   │   └── api/                   # Server-side Route Handlers (keys stay here)
│   │       ├── routes/            # POST multi-objective routing & Pareto computation
│   │       ├── environment/       # GET live snapshot, stations & departure forecast
│   │       ├── hazards/           # GET/POST/PATCH crowdsourced hazards
│   │       ├── journeys/          # GET/POST/PATCH/DELETE saved journeys (Supabase mode)
│   │       └── geocode/           # GET geocoding / reverse lookup proxy
│   ├── components/
│   │   ├── ui/                    # shadcn/ui Radix primitives (Button, Badge, Card, etc.)
│   │   ├── map/                   # (Future) MapLibre GL wrapper hook, route & station layers
│   │   ├── charts/                # (Future) Recharts Pareto frontier, elevation & pollutant profiles
│   │   ├── provenance-badge.tsx   # Standardized provenance pill component
│   │   └── theme-toggle.tsx       # Optional dark/light class toggle
│   ├── lib/
│   │   ├── constants.ts           # City bboxes, route profiles, physics & normalization refs
│   │   ├── env.ts                 # Zod-validated public/server env loaders
│   │   ├── utils.ts               # cn(), formatting, createSourceMeta()
│   │   ├── persistence/           # Repository interface, localStorage default & Supabase adapter
│   │   │   ├── repository.ts
│   │   │   ├── local-storage-repository.ts
│   │   │   ├── supabase-repository.ts
│   │   │   └── index.ts
│   │   ├── engines/               # (Future) Decoupled graph, env, effort, safety & shade engines
│   │   └── validation/            # (Future) Zod API request/response schemas
│   └── types/
│       └── citycyclist.ts         # Complete shared TypeScript domain contracts
├── .env.example
├── components.json
├── next.config.mjs
├── tailwind.config.ts
├── tsconfig.json
└── vitest.config.ts
```

---

## 4. Exact Dependencies & Licensing Notes

### Application Dependencies
| Package | Purpose | License |
| --- | --- | --- |
| `next` (`^15.5.0`) | App Router framework, RSC, Route Handlers, Vercel runtime | MIT |
| `react` / `react-dom` (`^19.1.0`) | UI runtime | MIT |
| `tailwindcss` (`^3.4.19`), `tailwindcss-animate` | Utility CSS & design tokens | MIT |
| `@radix-ui/react-*` | Accessible primitives for shadcn/ui components | MIT |
| `class-variance-authority`, `clsx`, `tailwind-merge` | Variant styling and class composition | Apache-2.0 / MIT |
| `lucide-react` | Consistent stroke iconography | ISC |
| `maplibre-gl` (`^5.3.0`) | WebGL vector map engine | BSD-3-Clause |
| `@turf/turf` (`^7.2.0`) | Geospatial distance, bbox, polygon/circle avoid zone ops | MIT |
| `recharts` (`^2.15.3`) | Elevation, pollutant, radar & Pareto scatter charts | MIT |
| `framer-motion` (`^12.6.2`) | Restrained state & panel transitions | MIT |
| `zod` (`^3.24.2`) | Strict API, env, and repository schema validation | MIT |
| `@supabase/supabase-js` (`^2.49.1`) | Optional PostgreSQL/PostGIS persistence adapter | MIT |

### Dev Dependencies
| Package | Purpose | License |
| --- | --- | --- |
| `typescript` (`^5.8.2`) | Strict static typing | Apache-2.0 |
| `vitest` (`^3.1.1`) | Unit tests for engines, normalization & repositories | MIT |
| `postcss`, `autoprefixer` | CSS build pipeline | MIT |

### External Data & Map Licensing
- **OpenStreetMap (ODbL 1.0):** Base road network, bikeways, surface tags, intersections, and POIs. Attribution required on every map view: `© OpenStreetMap contributors`.
- **OpenFreeMap / CARTO GL Vector Tiles:** Free vector basemaps defaulting to `tiles.openfreemap.org/styles/dark` and `/positron` (fallback: CARTO Dark Matter / Positron GL). Never substitute `tile.openstreetmap.org` as a bulk raster source.
- **Open-Meteo (CC-BY 4.0 for free non-commercial tier):** Hourly weather, wind vectors, solar radiation, elevation (SRTM/Copernicus DEM), and CAMS air quality forecasts. Attribution required.
- **OpenAQ v3 (CC-BY 4.0 / provider-specific):** Reference and community ground monitoring stations for PM2.5, PM10, NO2, O3, CO. Each station retains its original provider tag and `isReferenceGrade` flag.
- **MapLibre GL (BSD-3-Clause):** Fully open-source rendering engine with zero proprietary tile key lock-in.

---

## 5. Caching, Rate Limiting & Graceful Degradation

### Caching TTLs (`CACHE_TTLS` in `src/lib/constants.ts`)
| Dataset | TTL | Strategy |
| --- | --- | --- |
| City OSM cycling graph | 24 h | Server in-memory / build cache keyed by `cityId` + graph version |
| DEM elevation profile | 7 days | Keyed by rounded coordinate hash (`1e-4` deg) |
| OpenAQ stations | 15 min | HTTP `Cache-Control: s-maxage=900, stale-while-revalidate=1800` |
| Open-Meteo weather | 10 min | Shared server cache per `cityId` |
| Open-Meteo air quality (CAMS) | 30 min | Shared server cache per `cityId` + target hour |
| Computed route (`ParetoResult`) | 5 min | Keyed by deterministic input hash (`cacheKey`) |

### Rate-Limit Protection
- Outbound calls to Overpass, OpenAQ, and Open-Meteo execute through server-side Route Handlers with request coalescing (in-flight promise deduping) and short timeouts (`8s` default, `12s` for Overpass).
- Inbound API routes apply lightweight per-IP sliding-window throttling (recommended with Vercel KV/Upstash in production; safe in-memory fallback for hackathon deployment).
- Users and client UI never hammer third-party APIs directly on map pan/drag.

### Graceful Degradation Matrix
| Upstream Failure | Impact on Routing | Provenance Assigned | User-Facing Notice |
| --- | --- | --- | --- |
| **OpenAQ unavailable** | Routing continues; switches to Open-Meteo CAMS gridded AQ | `modelled` (or `cached` if stale cache exists) | "Live monitoring stations unavailable — using CAMS modelled AQ." |
| **Open-Meteo AQ unavailable** | Routing continues; uses cached stations or disables AQ penalty weight | `cached` or `unknown` | "Air quality forecast unavailable — route ranked without live AQ." |
| **Elevation API unavailable** | Routing continues; sets `elevationGainM` unknown / flat fallback | `unknown` | "Elevation service unreachable — climbing & effort scores omitted." |
| **Weather/Solar unavailable** | Routing continues; wind = `null`, shade uses base OSM canopy proxy | `estimated` or `unknown` | "Live wind/temperature unavailable — headwind adjustment disabled." |
| **Overpass timeout** | Serves last cached `CityGraph` for the city if present | `cached` | "Using cached road network snapshot from `<timestamp>`." |
| **Supabase unset / offline** | Persists saved routes, avoid zones & hazards in `localStorage` | N/A (`storageBackend: 'local_storage'`) | Subtle storage badge on `/saved` indicating local browser storage. |

---

## 6. Optional Supabase PostgreSQL + PostGIS Schema

See [`docs/supabase-schema.sql`](./supabase-schema.sql) for the full DDL, PostGIS `GIST` spatial indexes, `updated_at` / geometry sync triggers, and Row Level Security policies covering:
- `saved_journeys`
- `hazard_reports` (with verification lifecycle and `expires_at` filtering)
- `trip_analytics`

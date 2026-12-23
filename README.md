# CityCyclist

**CityCyclist** is a multi-objective cycling route planning and urban mobility intelligence web application built with Next.js (App Router), TypeScript (strict mode), MapLibre GL, Turf.js, Recharts, and Tailwind CSS.

> **Current status:** Architectural foundation, design system tokens, shared TypeScript contracts, persistence repository layer (`localStorage` default + optional Supabase PostGIS adapter), and documentation. Feature pages and routing engines are intentionally deferred to subsequent build steps.

## Key Principles

- **No fabricated telemetry:** Every environmental, elevation, safety, weather, and routing metric carries an explicit `DataProvenance` tag (`measured` | `modelled` | `estimated` | `cached` | `unknown`), source name, and timestamp/freshness.
- **Zero-config local persistence:** Runs cleanly with **zero database environment variables** using `localStorage`. Setting `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` activates the optional server-side Supabase PostgreSQL/PostGIS adapter.
- **Server-side secrets:** All third-party API keys stay exclusively in Next.js Route Handlers.
- **Open vector basemaps:** Uses MapLibre GL with OpenFreeMap dark/positron styles (CARTO GL fallback) and full OpenStreetMap ODbL attribution.

## Supported Cities

- **New Delhi** (`delhi`) — `INDIA_NAQI`
- **San Francisco** (`san-francisco`) — `US_EPA`
- **Bengaluru** (`bengaluru`) — `INDIA_NAQI`

## Getting Started

```bash
cp .env.example .env.local
npm install
npm run dev
```

## Verification Commands

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Vitest unit tests
npm run build       # Production Next.js build
```

## Documentation

- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — System architecture, data flow, directory layout, licensing, caching, and graceful degradation.
- [`docs/supabase-schema.sql`](./docs/supabase-schema.sql) — Optional PostgreSQL + PostGIS schema for saved routes, hazard reports, and trip analytics.

## Data & Map Attributions

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL 1.0)
- Vector tiles © [OpenFreeMap](https://openfreemap.org) / [CARTO](https://carto.com/attributions)
- Weather, elevation & atmospheric forecasts: Open-Meteo (planned)
- Ground air quality observations: OpenAQ v3 (planned)

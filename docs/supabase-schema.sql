-- ============================================================================
-- CityCyclist — Optional Supabase PostgreSQL + PostGIS Schema
-- ============================================================================
-- Only required when activating the optional Supabase persistence adapter
-- (by setting BOTH NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).
-- The application runs cleanly with zero database env vars via localStorage.
-- ============================================================================

-- Enable PostGIS for spatial hazard queries and corridor filtering
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Saved Journeys
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.saved_journeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  city_id TEXT NOT NULL CHECK (city_id IN ('delhi', 'san-francisco', 'bengaluru')),
  origin_json JSONB NOT NULL,
  destination_json JSONB NOT NULL,
  via_waypoints_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  profile_id TEXT NOT NULL CHECK (
    profile_id IN (
      'fastest', 'cleanest', 'flattest', 'safest', 'quietest',
      'coolest', 'smoothest', 'balanced', 'ebike', 'beginner'
    )
  ),
  rider_config_json JSONB NOT NULL,
  avoid_zones_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  snapshot_json JSONB NOT NULL,
  route_geom geometry(LineString, 4326),
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  notes TEXT,
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_saved_journeys_city
  ON public.saved_journeys (city_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_saved_journeys_geom
  ON public.saved_journeys USING GIST (route_geom);

-- ----------------------------------------------------------------------------
-- Crowdsourced Hazard Reports (with verification lifecycle & expiry)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hazard_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id TEXT NOT NULL CHECK (city_id IN ('delhi', 'san-francisco', 'bengaluru')),
  type TEXT NOT NULL CHECK (
    type IN (
      'pothole', 'broken_glass', 'construction', 'waterlogging',
      'blocked_lane', 'poor_lighting', 'aggressive_traffic',
      'stray_animals', 'other'
    )
  ),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  location_geom geometry(Point, 4326) NOT NULL,
  location_label TEXT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN (
      'unverified', 'community_confirmed', 'moderator_verified',
      'disputed', 'expired', 'resolved'
    )
  ),
  upvotes INTEGER NOT NULL DEFAULT 0 CHECK (upvotes >= 0),
  downvotes INTEGER NOT NULL DEFAULT 0 CHECK (downvotes >= 0),
  affects_routing BOOLEAN NOT NULL DEFAULT TRUE,
  meta_json JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hazard_reports_active
  ON public.hazard_reports (city_id, verification_status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_hazard_reports_geom
  ON public.hazard_reports USING GIST (location_geom);

-- ----------------------------------------------------------------------------
-- Trip Analytics Ledger (anonymized / opt-in ride summaries)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trip_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  saved_journey_id UUID REFERENCES public.saved_journeys(id) ON DELETE SET NULL,
  city_id TEXT NOT NULL CHECK (city_id IN ('delhi', 'san-francisco', 'bengaluru')),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  profile_id TEXT NOT NULL,
  distance_m DOUBLE PRECISION NOT NULL CHECK (distance_m >= 0),
  duration_s DOUBLE PRECISION NOT NULL CHECK (duration_s >= 0),
  elevation_gain_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  estimated_kcal DOUBLE PRECISION,
  estimated_inhaled_dose_ug DOUBLE PRECISION,
  dose_avoided_vs_fastest_ug DOUBLE PRECISION,
  co2_avoided_grams DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_pm25_ug_m3 DOUBLE PRECISION,
  safety_score DOUBLE PRECISION,
  meta_json JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trip_analytics_city_date
  ON public.trip_analytics (city_id, completed_at DESC);

-- ----------------------------------------------------------------------------
-- Trigger to keep updated_at and location_geom synchronized
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_saved_journeys_updated_at ON public.saved_journeys;
CREATE TRIGGER trg_saved_journeys_updated_at
  BEFORE UPDATE ON public.saved_journeys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_hazard_reports_geom ON public.hazard_reports;
CREATE OR REPLACE FUNCTION public.sync_hazard_location_geom()
RETURNS TRIGGER AS $$
BEGIN
  NEW.location_geom = ST_SetSRID(ST_MakePoint(NEW.lng, NEW.lat), 4326);
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hazard_reports_geom
  BEFORE INSERT OR UPDATE ON public.hazard_reports
  FOR EACH ROW EXECUTE FUNCTION public.sync_hazard_location_geom();

-- ----------------------------------------------------------------------------
-- Row Level Security (server-side service role bypasses RLS; protect anon key)
-- ----------------------------------------------------------------------------
ALTER TABLE public.saved_journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hazard_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_analytics ENABLE ROW LEVEL SECURITY;

-- Public read-only view for active verified hazards (writes go via Next.js Route Handlers)
DROP POLICY IF EXISTS "Public read active hazards" ON public.hazard_reports;
CREATE POLICY "Public read active hazards"
  ON public.hazard_reports
  FOR SELECT
  USING (expires_at > now() AND verification_status NOT IN ('expired', 'resolved'));

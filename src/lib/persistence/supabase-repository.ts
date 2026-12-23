import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '@/lib/env';
import type {
  AvoidZone,
  CityId,
  DataSourceMeta,
  HazardReport,
  HazardSeverity,
  HazardType,
  HazardVerificationStatus,
  RiderConfig,
  RouteProfileId,
  SavedJourney,
  TripAnalytics,
  Waypoint,
} from '@/types/citycyclist';
import type {
  CityCyclistRepository,
  HazardQueryOptions,
  JourneyQueryOptions,
} from './repository';

interface SavedJourneyRow {
  id: string;
  name: string;
  city_id: CityId;
  origin_json: Waypoint;
  destination_json: Waypoint;
  via_waypoints_json: Waypoint[];
  profile_id: RouteProfileId;
  rider_config_json: RiderConfig;
  avoid_zones_json: AvoidZone[];
  snapshot_json: SavedJourney['snapshot'];
  tags: string[];
  notes: string | null;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

interface HazardReportRow {
  id: string;
  city_id: CityId;
  type: HazardType;
  severity: HazardSeverity;
  title: string;
  description: string;
  lat: number;
  lng: number;
  location_label: string | null;
  reported_at: string;
  expires_at: string;
  updated_at: string;
  verification_status: HazardVerificationStatus;
  upvotes: number;
  downvotes: number;
  affects_routing: boolean;
  meta_json: DataSourceMeta;
}

interface TripAnalyticsRow {
  id: string;
  saved_journey_id: string | null;
  city_id: CityId;
  completed_at: string;
  profile_id: RouteProfileId;
  distance_m: number;
  duration_s: number;
  elevation_gain_m: number;
  estimated_kcal: number | null;
  estimated_inhaled_dose_ug: number | null;
  dose_avoided_vs_fastest_ug: number | null;
  co2_avoided_grams: number;
  avg_pm25_ug_m3: number | null;
  safety_score: number | null;
  meta_json: DataSourceMeta;
}

function mapJourneyRow(row: SavedJourneyRow): SavedJourney {
  return {
    id: row.id,
    name: row.name,
    cityId: row.city_id,
    origin: row.origin_json,
    destination: row.destination_json,
    viaWaypoints: row.via_waypoints_json ?? [],
    profileId: row.profile_id,
    riderConfig: row.rider_config_json,
    avoidZones: row.avoid_zones_json ?? [],
    snapshot: row.snapshot_json,
    tags: row.tags ?? [],
    notes: row.notes ?? undefined,
    isFavorite: row.is_favorite,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    storageBackend: 'supabase',
  };
}

function mapHazardRow(row: HazardReportRow): HazardReport {
  return {
    id: row.id,
    cityId: row.city_id,
    type: row.type,
    severity: row.severity,
    title: row.title,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    locationLabel: row.location_label ?? undefined,
    reportedAt: row.reported_at,
    expiresAt: row.expires_at,
    updatedAt: row.updated_at,
    verificationStatus: row.verification_status,
    upvotes: row.upvotes,
    downvotes: row.downvotes,
    affectsRouting: row.affects_routing,
    meta: row.meta_json,
  };
}

function mapAnalyticsRow(row: TripAnalyticsRow): TripAnalytics {
  return {
    id: row.id,
    savedJourneyId: row.saved_journey_id,
    cityId: row.city_id,
    completedAt: row.completed_at,
    profileId: row.profile_id,
    distanceM: row.distance_m,
    durationS: row.duration_s,
    elevationGainM: row.elevation_gain_m,
    estimatedKcal: row.estimated_kcal,
    estimatedInhaledDoseUg: row.estimated_inhaled_dose_ug,
    doseAvoidedVsFastestUg: row.dose_avoided_vs_fastest_ug,
    co2AvoidedGrams: row.co2_avoided_grams,
    avgPm25UgM3: row.avg_pm25_ug_m3,
    safetyScore: row.safety_score,
    meta: row.meta_json,
  };
}

/**
 * Optional server-only Supabase PostgreSQL + PostGIS repository adapter.
 * Activated strictly when NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * are both present in server environment variables.
 */
export class SupabaseRepository implements CityCyclistRepository {
  readonly backend = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(supabaseUrl?: string, serviceRoleKey?: string) {
    if (typeof window !== 'undefined') {
      throw new Error('SupabaseRepository is server-side only.');
    }
    const env = getServerEnv();
    const url = supabaseUrl ?? env.supabaseUrl;
    const key = serviceRoleKey ?? env.supabaseServiceRoleKey;
    if (!url || !key) {
      throw new Error(
        'SupabaseRepository requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      );
    }
    this.client = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  async listSavedJourneys(options?: JourneyQueryOptions): Promise<SavedJourney[]> {
    let query = this.client
      .from('saved_journeys')
      .select('*')
      .order('updated_at', { ascending: false });

    if (options?.cityId) query = query.eq('city_id', options.cityId);
    if (options?.favoritesOnly) query = query.eq('is_favorite', true);

    const { data, error } = await query;
    if (error) throw new Error(`Supabase listSavedJourneys failed: ${error.message}`);
    return ((data ?? []) as SavedJourneyRow[]).map(mapJourneyRow);
  }

  async getSavedJourneyById(id: string): Promise<SavedJourney | null> {
    const { data, error } = await this.client
      .from('saved_journeys')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(`Supabase getSavedJourneyById failed: ${error.message}`);
    return data ? mapJourneyRow(data as SavedJourneyRow) : null;
  }

  async saveJourney(
    input: Omit<SavedJourney, 'id' | 'createdAt' | 'updatedAt' | 'storageBackend'> & {
      id?: string;
    },
  ): Promise<SavedJourney> {
    const lineStringWkt =
      input.snapshot.coordinates.length >= 2
        ? `SRID=4326;LINESTRING(${input.snapshot.coordinates
            .map(([lng, lat]) => `${lng} ${lat}`)
            .join(',')})`
        : null;

    const payload = {
      ...(input.id ? { id: input.id } : {}),
      name: input.name,
      city_id: input.cityId,
      origin_json: input.origin,
      destination_json: input.destination,
      via_waypoints_json: input.viaWaypoints,
      profile_id: input.profileId,
      rider_config_json: input.riderConfig,
      avoid_zones_json: input.avoidZones,
      snapshot_json: input.snapshot,
      route_geom: lineStringWkt,
      tags: input.tags,
      notes: input.notes ?? null,
      is_favorite: input.isFavorite,
      last_used_at: input.lastUsedAt ?? null,
    };

    const { data, error } = await this.client
      .from('saved_journeys')
      .upsert(payload)
      .select('*')
      .single();
    if (error) throw new Error(`Supabase saveJourney failed: ${error.message}`);
    return mapJourneyRow(data as SavedJourneyRow);
  }

  async updateSavedJourney(
    id: string,
    patch: Partial<Pick<SavedJourney, 'name' | 'notes' | 'tags' | 'isFavorite' | 'lastUsedAt'>>,
  ): Promise<SavedJourney | null> {
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload.name = patch.name;
    if (patch.notes !== undefined) payload.notes = patch.notes;
    if (patch.tags !== undefined) payload.tags = patch.tags;
    if (patch.isFavorite !== undefined) payload.is_favorite = patch.isFavorite;
    if (patch.lastUsedAt !== undefined) payload.last_used_at = patch.lastUsedAt;

    const { data, error } = await this.client
      .from('saved_journeys')
      .update(payload)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(`Supabase updateSavedJourney failed: ${error.message}`);
    return data ? mapJourneyRow(data as SavedJourneyRow) : null;
  }

  async deleteSavedJourney(id: string): Promise<boolean> {
    const { error, count } = await this.client
      .from('saved_journeys')
      .delete({ count: 'exact' })
      .eq('id', id);
    if (error) throw new Error(`Supabase deleteSavedJourney failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listHazardReports(options?: HazardQueryOptions): Promise<HazardReport[]> {
    const activeOnly = options?.activeOnly ?? true;
    let query = this.client
      .from('hazard_reports')
      .select('*')
      .order('reported_at', { ascending: false });

    if (options?.cityId) query = query.eq('city_id', options.cityId);
    if (activeOnly) {
      query = query
        .gt('expires_at', new Date().toISOString())
        .not('verification_status', 'in', '(expired,resolved)');
    }

    const { data, error } = await query;
    if (error) throw new Error(`Supabase listHazardReports failed: ${error.message}`);
    return ((data ?? []) as HazardReportRow[]).map(mapHazardRow);
  }

  async createHazardReport(
    report: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>,
  ): Promise<HazardReport> {
    const payload = {
      city_id: report.cityId,
      type: report.type,
      severity: report.severity,
      title: report.title,
      description: report.description,
      lat: report.lat,
      lng: report.lng,
      location_geom: `SRID=4326;POINT(${report.lng} ${report.lat})`,
      location_label: report.locationLabel ?? null,
      expires_at: report.expiresAt,
      verification_status: report.verificationStatus,
      upvotes: report.upvotes,
      downvotes: report.downvotes,
      affects_routing: report.affectsRouting,
      meta_json: report.meta,
    };

    const { data, error } = await this.client
      .from('hazard_reports')
      .insert(payload)
      .select('*')
      .single();
    if (error) throw new Error(`Supabase createHazardReport failed: ${error.message}`);
    return mapHazardRow(data as HazardReportRow);
  }

  async voteHazardReport(id: string, vote: 'up' | 'down'): Promise<HazardReport | null> {
    const { data: existing, error: fetchError } = await this.client
      .from('hazard_reports')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (fetchError) throw new Error(`Supabase voteHazardReport failed: ${fetchError.message}`);
    if (!existing) return null;

    const row = existing as HazardReportRow;
    const upvotes = row.upvotes + (vote === 'up' ? 1 : 0);
    const downvotes = row.downvotes + (vote === 'down' ? 1 : 0);
    let verificationStatus = row.verification_status;
    if (verificationStatus === 'unverified' && upvotes >= 3 && upvotes > downvotes) {
      verificationStatus = 'community_confirmed';
    } else if (downvotes >= 3 && downvotes > upvotes * 2) {
      verificationStatus = 'disputed';
    }

    const { data, error } = await this.client
      .from('hazard_reports')
      .update({
        upvotes,
        downvotes,
        verification_status: verificationStatus,
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(`Supabase voteHazardReport update failed: ${error.message}`);
    return data ? mapHazardRow(data as HazardReportRow) : null;
  }

  async deleteHazardReport(id: string): Promise<boolean> {
    const { error, count } = await this.client
      .from('hazard_reports')
      .delete({ count: 'exact' })
      .eq('id', id);
    if (error) throw new Error(`Supabase deleteHazardReport failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listAvoidZones(): Promise<AvoidZone[]> {
    // Personal avoid zones are stored per-user client-side unless auth is enabled.
    return [];
  }

  async saveAvoidZone(zone: AvoidZone): Promise<AvoidZone> {
    return zone;
  }

  async deleteAvoidZone(): Promise<boolean> {
    return false;
  }

  async listTripAnalytics(cityId?: CityId): Promise<TripAnalytics[]> {
    let query = this.client
      .from('trip_analytics')
      .select('*')
      .order('completed_at', { ascending: false });
    if (cityId) query = query.eq('city_id', cityId);

    const { data, error } = await query;
    if (error) throw new Error(`Supabase listTripAnalytics failed: ${error.message}`);
    return ((data ?? []) as TripAnalyticsRow[]).map(mapAnalyticsRow);
  }

  async recordTripAnalytics(entry: Omit<TripAnalytics, 'id'>): Promise<TripAnalytics> {
    const payload = {
      saved_journey_id: entry.savedJourneyId ?? null,
      city_id: entry.cityId,
      completed_at: entry.completedAt,
      profile_id: entry.profileId,
      distance_m: entry.distanceM,
      duration_s: entry.durationS,
      elevation_gain_m: entry.elevationGainM,
      estimated_kcal: entry.estimatedKcal,
      estimated_inhaled_dose_ug: entry.estimatedInhaledDoseUg,
      dose_avoided_vs_fastest_ug: entry.doseAvoidedVsFastestUg,
      co2_avoided_grams: entry.co2AvoidedGrams,
      avg_pm25_ug_m3: entry.avgPm25UgM3,
      safety_score: entry.safetyScore,
      meta_json: entry.meta,
    };

    const { data, error } = await this.client
      .from('trip_analytics')
      .insert(payload)
      .select('*')
      .single();
    if (error) throw new Error(`Supabase recordTripAnalytics failed: ${error.message}`);
    return mapAnalyticsRow(data as TripAnalyticsRow);
  }
}

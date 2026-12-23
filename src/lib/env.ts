import { z } from 'zod';
import { MAP_DEFAULTS } from '@/lib/constants';

/**
 * Public (client-safe) configuration schema.
 * Never place secret API keys or service-role keys in this schema.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_MAP_STYLE_DARK: z.string().url().optional(),
  NEXT_PUBLIC_MAP_STYLE_LIGHT: z.string().url().optional(),
});

/**
 * Server-only configuration schema.
 * Read exclusively inside Next.js Route Handlers or Server Components.
 */
const serverEnvSchema = z.object({
  OPENAQ_API_KEY: z.string().optional(),
  OPEN_METEO_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OVERPASS_API_URL: z.string().url().optional(),
  ELEVATION_API_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
});

function emptyToUndefined(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getPublicEnv() {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_MAP_STYLE_DARK: emptyToUndefined(process.env.NEXT_PUBLIC_MAP_STYLE_DARK),
    NEXT_PUBLIC_MAP_STYLE_LIGHT: emptyToUndefined(process.env.NEXT_PUBLIC_MAP_STYLE_LIGHT),
  });

  if (!parsed.success) {
    return {
      mapStyleDark: MAP_DEFAULTS.darkStyleUrl,
      mapStyleLight: MAP_DEFAULTS.lightStyleUrl,
    };
  }

  return {
    mapStyleDark: parsed.data.NEXT_PUBLIC_MAP_STYLE_DARK ?? MAP_DEFAULTS.darkStyleUrl,
    mapStyleLight: parsed.data.NEXT_PUBLIC_MAP_STYLE_LIGHT ?? MAP_DEFAULTS.lightStyleUrl,
  };
}

export function getServerEnv() {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv() must never be called from client-side code.');
  }

  const parsed = serverEnvSchema.safeParse({
    OPENAQ_API_KEY: emptyToUndefined(process.env.OPENAQ_API_KEY),
    OPEN_METEO_API_KEY: emptyToUndefined(process.env.OPEN_METEO_API_KEY),
    GEMINI_API_KEY: emptyToUndefined(process.env.GEMINI_API_KEY),
    OPENAI_API_KEY: emptyToUndefined(process.env.OPENAI_API_KEY),
    OVERPASS_API_URL: emptyToUndefined(process.env.OVERPASS_API_URL),
    ELEVATION_API_URL: emptyToUndefined(process.env.ELEVATION_API_URL),
    NEXT_PUBLIC_SUPABASE_URL: emptyToUndefined(process.env.NEXT_PUBLIC_SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: emptyToUndefined(process.env.SUPABASE_SERVICE_ROLE_KEY),
  });

  if (!parsed.success) {
    return {
      openAqApiKey: undefined,
      openMeteoApiKey: undefined,
      geminiApiKey: undefined,
      openaiApiKey: undefined,
      overpassApiUrl: 'https://overpass-api.de/api/interpreter',
      elevationApiUrl: 'https://api.open-meteo.com/v1/elevation',
      supabaseUrl: undefined,
      supabaseServiceRoleKey: undefined,
    };
  }

  return {
    openAqApiKey: parsed.data.OPENAQ_API_KEY,
    openMeteoApiKey: parsed.data.OPEN_METEO_API_KEY,
    geminiApiKey: parsed.data.GEMINI_API_KEY,
    openaiApiKey: parsed.data.OPENAI_API_KEY,
    overpassApiUrl: parsed.data.OVERPASS_API_URL ?? 'https://overpass-api.de/api/interpreter',
    elevationApiUrl: parsed.data.ELEVATION_API_URL ?? 'https://api.open-meteo.com/v1/elevation',
    supabaseUrl: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    supabaseServiceRoleKey: parsed.data.SUPABASE_SERVICE_ROLE_KEY,
  };
}

/**
 * Returns true strictly when BOTH Supabase env vars are configured server-side.
 * App must remain completely functional when this returns false.
 */
export function isSupabaseConfigured(): boolean {
  if (typeof window !== 'undefined') return false;
  const env = getServerEnv();
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

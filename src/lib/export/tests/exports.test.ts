import { describe, expect, it } from 'vitest';
import {
  buildGeoJsonCollection,
  buildGpxDocument,
  buildTripReport,
  escapeXml,
} from '@/lib/export';
import {
  MAX_ROUTE_HISTORY,
  appendRouteHistory,
  clearRouteHistory,
  deleteRouteHistoryItem,
  formatDistance,
  formatElevation,
  listRouteHistory,
  listSavedDestinations,
  loadRiderPreferences,
  removeSavedDestination,
  saveRiderPreferences,
  upsertSavedDestination,
} from '@/lib/persistence/preferences';
import type { KeyValueStorage } from '@/lib/persistence/local-storage-repository';

function createMockStorage(): KeyValueStorage {
  const store = new Map<string, string>();
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

describe('GPX 1.1 Exporter', () => {
  it('escapes XML special characters and omits <ele> cleanly when null', () => {
    const gpx = buildGpxDocument({
      name: 'Connaught & India <Gate> "Ride"',
      description: "Test's corridor & metrics",
      timeIso: '2026-12-23T06:00:00.000Z',
      waypoints: [{ lat: 28.6315, lon: 77.2167, name: 'A & B', sym: 'Flag' }],
      coordinates: [
        [77.2167, 28.6315],
        [77.2295, 28.6129],
      ],
      elevationsM: [215.4, null],
    });

    expect(gpx.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(gpx).toContain('<gpx version="1.1" creator="CityCyclist"');
    expect(gpx).toContain('Connaught &amp; India &lt;Gate&gt; &quot;Ride&quot;');
    expect(gpx).toContain('Test&apos;s corridor &amp; metrics');
    expect(gpx).toContain('OpenStreetMap');
    expect(gpx).toContain('Open-Meteo');
    expect(gpx).toContain('<ele>215.4</ele>');
    expect(gpx).toContain('<trkpt lat="28.612900" lon="77.229500" />');
    expect(escapeXml('<a&b>')).toBe('&lt;a&amp;b&gt;');
  });
});

describe('GeoJSON FeatureCollection Exporter', () => {
  it('emits valid LineString + Point features with structured metadata', () => {
    const geo = buildGeoJsonCollection({
      name: 'Embarcadero to Alamo Square',
      cityId: 'san-francisco',
      profileId: 'flattest',
      coordinates: [
        [-122.3937, 37.7955],
        [-122.4328, 37.7763],
      ],
      elevationsM: [4.2, 62.1],
      distanceM: 4200,
      durationS: 1080,
      totalAscentM: 68,
      avgPm25UgM3: 6.8,
      inhaledDoseUg: 1.9,
      inhaledDoseUncertainty: { low: 1.3, mid: 1.9, high: 2.6 },
      safetyScore: 76.4,
      avgShadeFraction: 0.41,
      confidenceScore: 84,
      provenance: 'OSM cached + CAMS modelled + OpenAQ measured',
      points: [
        { lon: -122.3937, lat: 37.7955, role: 'origin', label: 'Embarcadero' },
        { lon: -122.4328, lat: 37.7763, role: 'destination', label: 'Alamo Square' },
      ],
      intersections: [
        {
          nodeId: 'n1',
          nodeIndex: 1,
          lat: 37.785,
          lon: -122.41,
          degree: 5,
          crossing: false,
          trafficSignals: false,
          turnAngleDeg: 78,
          incomingHighway: 'residential',
          outgoingHighway: 'primary',
          severity: 'high',
          reasons: ['5-way junction'],
        },
      ],
    });

    expect(geo.type).toBe('FeatureCollection');
    expect(geo.features.length).toBe(4);
    expect(geo.features[0]?.geometry.type).toBe('LineString');
    expect(geo.features[0]?.geometry.coordinates[0]).toEqual([-122.3937, 37.7955, 4.2]);
    expect(geo.features[0]?.properties.inhaledDoseUg).toBe(1.9);
    expect(geo.features[3]?.properties.featureType).toBe('complex_junction');
  });
});

describe('Trip Report Generator', () => {
  it('generates Markdown, JSON, and printable HTML with disclaimers and CO2 assumptions', () => {
    const report = buildTripReport({
      title: 'Morning Commute',
      cityName: 'New Delhi',
      originLabel: 'Connaught Place',
      destinationLabel: 'India Gate',
      departureIso: '2026-12-23T06:00:00.000Z',
      profileLabel: 'Cleanest',
      bikeType: 'hybrid',
      cyclistProfile: 'commuter',
      distanceM: 3000,
      durationS: 720,
      totalAscentM: 12,
      avgPm25UgM3: 180,
      inhaledDoseUg: 42.5,
      uncertainty: { low: 29.8, mid: 42.5, high: 58.2 },
      safetyScore: 71.2,
      avgShadeFraction: 0.35,
      confidenceOverall: 0.78,
      provenanceSummary: 'CAMS modelled + OpenAQ measured + estimated dose',
      openAqStatus: '8 active measured stations',
      generatedAtIso: '2026-12-23T06:01:00.000Z',
    });

    expect(report.co2AvoidedVsCarGrams).toBe(510); // 3 km * 170 g/km
    expect(report.co2AvoidedVsTwoWheelerGrams).toBe(195); // 3 km * 65 g/km
    expect(report.markdown).toContain('Lower estimated inhaled exposure does not guarantee');
    expect(report.markdown).toContain('NOT a guaranteed or verified carbon offset');
    expect(report.html).toContain('@media print');
    expect(report.html).toContain('Open-Meteo CAMS');
    expect(report.json.schema).toBe('citycyclist.trip-report.v1');
  });
});

describe('Module G Preferences, Destinations & Route History', () => {
  it('persists preferences and formats metric vs imperial units cleanly', () => {
    const storage = createMockStorage();
    saveRiderPreferences(
      { bikeType: 'ebike', paceMultiplier: 1.2, units: 'imperial', maxGradePct: 9 },
      storage,
    );
    const loaded = loadRiderPreferences(storage);
    expect(loaded.bikeType).toBe('ebike');
    expect(loaded.paceMultiplier).toBe(1.2);
    expect(loaded.units).toBe('imperial');
    expect(loaded.maxGradePct).toBe(9);

    expect(formatDistance(1609.344, 'imperial')).toBe('1.00 mi');
    expect(formatDistance(2500, 'metric')).toBe('2.50 km');
    expect(formatElevation(100, 'imperial')).toBe('328 ft');
    expect(formatElevation(100, 'metric')).toBe('100 m');
  });

  it('supports Saved Destinations CRUD filtered by city', () => {
    const storage = createMockStorage();
    const home = upsertSavedDestination(
      { label: 'Home', cityId: 'delhi', lat: 28.63, lon: 77.21, tag: 'home' },
      storage,
    );
    upsertSavedDestination(
      { label: 'Campus', cityId: 'bengaluru', lat: 12.97, lon: 77.59, tag: 'campus' },
      storage,
    );
    expect(listSavedDestinations('delhi', storage).length).toBe(1);
    expect(listSavedDestinations(undefined, storage).length).toBe(2);
    expect(removeSavedDestination(home.id, storage)).toBe(true);
    expect(listSavedDestinations('delhi', storage).length).toBe(0);
  });

  it('deduplicates history within 5 min and caps list at 25 entries', () => {
    const storage = createMockStorage();
    const baseMs = Date.parse('2026-12-23T06:00:00.000Z');
    appendRouteHistory(
      {
        cityId: 'delhi',
        originLabel: 'A',
        originLat: 28.63,
        originLon: 77.21,
        destinationLabel: 'B',
        destinationLat: 28.61,
        destinationLon: 77.23,
        mode: 'point',
        profileId: 'balanced',
        distanceM: 3000,
        durationS: 600,
        ascentM: 10,
        inhaledDoseUg: 40,
        safetyScore: 70,
        queryString: 'city=delhi',
        computedAt: new Date(baseMs).toISOString(),
      },
      storage,
    );
    // Same corridor 2 minutes later should deduplicate
    appendRouteHistory(
      {
        cityId: 'delhi',
        originLabel: 'A',
        originLat: 28.63,
        originLon: 77.21,
        destinationLabel: 'B',
        destinationLat: 28.61,
        destinationLon: 77.23,
        mode: 'point',
        profileId: 'cleanest',
        distanceM: 3100,
        durationS: 620,
        ascentM: 12,
        inhaledDoseUg: 35,
        safetyScore: 74,
        queryString: 'city=delhi&profile=cleanest',
        computedAt: new Date(baseMs + 2 * 60_000).toISOString(),
      },
      storage,
    );
    expect(listRouteHistory(storage).length).toBe(1);
    expect(listRouteHistory(storage)[0]?.profileId).toBe('cleanest');

    // Push 30 distinct entries -> capped at MAX_ROUTE_HISTORY (25)
    for (let i = 0; i < 30; i++) {
      appendRouteHistory(
        {
          cityId: 'san-francisco',
          originLabel: `O${i}`,
          originLat: 37.77 + i * 0.002,
          originLon: -122.41,
          destinationLabel: `D${i}`,
          destinationLat: 37.78 + i * 0.002,
          destinationLon: -122.42,
          mode: 'point',
          profileId: 'balanced',
          distanceM: 2000,
          durationS: 500,
          ascentM: 20,
          inhaledDoseUg: 2,
          safetyScore: 75,
          queryString: `city=san-francisco&i=${i}`,
          computedAt: new Date(baseMs + (i + 10) * 60_000).toISOString(),
        },
        storage,
      );
    }
    const all = listRouteHistory(storage);
    expect(all.length).toBe(MAX_ROUTE_HISTORY);
    const firstId = all[0]?.id;
    if (firstId) deleteRouteHistoryItem(firstId, storage);
    expect(listRouteHistory(storage).length).toBe(MAX_ROUTE_HISTORY - 1);
    clearRouteHistory(storage);
    expect(listRouteHistory(storage).length).toBe(0);
  });
});

/**
 * Service-area tagging for leads. Pure functions (no Firebase), unit-tested in
 * service-area.test.ts.
 *
 * A lead's ZIP is looked up in a table of ZIP centroids and tagged by straight-
 * line distance from Carmichael (moved from downtown Sacramento on 2026-12-26 so
 * the 30-mile circle covers Auburn and Placerville to the northeast while
 * Stockton, Lodi and Tracy stay out). Keep this in step with the Meta ad set's
 * location ("Carmichael, California + 30 mi"):
 *   in      — within SERVICE_RADIUS_MI (or on the alwaysIn override list)
 *   out     — beyond it (or on alwaysOut, or a valid ZIP outside our table)
 *   unknown — missing/invalid ZIP, or a Sacramento-region ZIP we can't place.
 * Unknown is treated like "in" everywhere: a real customer is never dropped.
 *
 * Out-of-area leads are still saved and alerted (with a warning prefix); they
 * are only skipped for painter matching and the uncontacted-lead alarm.
 * Overrides live in Firestore at settings/serviceArea { alwaysIn, alwaysOut }.
 */
import { CA_ZIPS } from './service-area-data';

export const SERVICE_CENTER = { lat: 38.6171, lng: -121.3283, label: 'Carmichael' };
export const SERVICE_RADIUS_MI = 30;

export type AreaStatus = 'in' | 'out' | 'unknown';

export interface AreaTag {
  status: AreaStatus;
  zip: string | null;
  place: string | null;
  miles: number | null;
  reason: 'radius' | 'override-in' | 'override-out' | 'outside-table' | 'no-zip' | 'unplaced';
  radiusMi: number;
}

export interface AreaOverrides {
  alwaysIn?: string[];
  alwaysOut?: string[];
}

/** Great-circle distance in miles. */
export function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** First 5-digit ZIP in the input, or null. */
export function normalizeZip(raw: unknown): string | null {
  const m = String(raw ?? '').match(/\b(\d{5})(?:-\d{4})?\b/);
  return m ? m[1] : null;
}

// Sacramento-region ZIP prefixes: a valid ZIP here that isn't in our table is
// "unknown" (probably a new ZIP), not "out".
const REGION_PREFIXES = ['956', '957', '958'];

export function classifyZip(raw: unknown, overrides: AreaOverrides = {}, radiusMi = SERVICE_RADIUS_MI): AreaTag {
  const zip = normalizeZip(raw);
  const base = { radiusMi };
  if (!zip) return { ...base, status: 'unknown', zip: null, place: null, miles: null, reason: 'no-zip' };

  const row = CA_ZIPS[zip];
  const place = row ? row[2] : null;
  const miles = row ? Math.round(milesBetween(SERVICE_CENTER.lat, SERVICE_CENTER.lng, row[0], row[1]) * 10) / 10 : null;

  if ((overrides.alwaysOut || []).map(normalizeZip).includes(zip)) {
    return { ...base, status: 'out', zip, place, miles, reason: 'override-out' };
  }
  if ((overrides.alwaysIn || []).map(normalizeZip).includes(zip)) {
    return { ...base, status: 'in', zip, place, miles, reason: 'override-in' };
  }
  if (!row) {
    return REGION_PREFIXES.some((p) => zip.startsWith(p))
      ? { ...base, status: 'unknown', zip, place: null, miles: null, reason: 'unplaced' }
      : { ...base, status: 'out', zip, place: null, miles: null, reason: 'outside-table' };
  }
  return { ...base, status: miles! <= radiusMi ? 'in' : 'out', zip, place, miles, reason: 'radius' };
}

/** Short human label, e.g. "Stockton, 38 mi" or "ZIP 10001, over 150 mi". */
export function areaLabel(tag: AreaTag): string {
  if (tag.place && tag.miles != null) return `${tag.place}, ${Math.round(tag.miles)} mi`;
  if (tag.zip && tag.reason === 'outside-table') return `ZIP ${tag.zip}, over 150 mi`;
  if (tag.zip) return `ZIP ${tag.zip}`;
  return 'no ZIP';
}

/** Prefix for team alerts: "" when in/unknown, else "⚠ Out of area (Stockton, 38 mi) — ". */
export function outOfAreaPrefix(tag: AreaTag | null | undefined): string {
  return tag && tag.status === 'out' ? `⚠ Out of area (${areaLabel(tag)}) — ` : '';
}

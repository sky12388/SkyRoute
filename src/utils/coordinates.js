/**
 * Parse pasted coordinate lines into structured stop objects.
 * Supports formats like:
 * - "3.14709888, 101.70561203"
 * - "3.14709888N 101.70561203E"
 * - "POLE-01 | 3.14709888, 101.70561203 | Jalan Bukit Bintang"
 * - "3.14709888, 101.70561203, Lampu rosak"
 */
export function parseCoordinateLines(text) {
  if (!text || !text.trim()) return [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results = [];

  lines.forEach((line, idx) => {
    // Match lat/lng with optional N/S/E/W suffixes
    const coordRegex =
      /(-?\d{1,3}(?:\.\d+)?)\s*([NSns])?\s*[,;\s\t/|]+\s*(-?\d{1,3}(?:\.\d+)?)\s*([EWew])?/;
    const match = line.match(coordRegex);
    if (!match) return;

    let lat = parseFloat(match[1]);
    const latDir = match[2]?.toUpperCase();
    let lng = parseFloat(match[3]);
    const lngDir = match[4]?.toUpperCase();

    if (latDir === 'S') lat = -Math.abs(lat);
    if (lngDir === 'W') lng = -Math.abs(lng);

    if (Number.isNaN(lat) || Number.isNaN(lng)) return;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

    // Extract any remaining text before/after the coordinate match as siteId / description
    const before = line.slice(0, match.index).replace(/^[,;\s\t/|-]+|[,;\s\t/|-]+$/g, '').trim();
    const after = line
      .slice(match.index + match[0].length)
      .replace(/^[,;\s\t/|-]+|[,;\s\t/|-]+$/g, '')
      .trim();

    const siteId = before || `STOP-${String(results.length + 1).padStart(2, '0')}`;
    const description = after || '';

    results.push({
      id: `paste-${Date.now()}-${idx}`,
      siteId,
      lat,
      lng,
      roadName: '',
      description,
      zone: 'Quick Paste',
      completed: false,
    });
  });

  return results;
}

/**
 * Haversine distance in kilometers between two lat/lng points.
 */
export function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Corridor-weighted distance that penalizes east-west crossings (e.g., across rail/highway
 * barriers between Sentul and Segambut) so poles along the same road corridor stay grouped.
 */
export function corridorDistanceKm(a, b) {
  const latDiff = (b.lat - a.lat) * 111.32;
  const lngDiff = (b.lng - a.lng) * 111.32 * Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  const eastWestPenalty = 1.6;
  return Math.hypot(latDiff, lngDiff * eastWestPenalty);
}

/**
 * Nearest-neighbor geographic clustering into zones of `perZone` sites.
 * Returns an array of { zoneNumber, zoneName, sites }.
 */
export function autoSplitIntoZones(sites, perZone = 5) {
  if (!sites.length) return [];
  const size = Math.max(1, Math.min(25, Number(perZone) || 5));
  const remaining = [...sites];
  const zones = [];
  let zoneNumber = 1;

  while (remaining.length > 0) {
    // Pick the northernmost/westernmost unvisited site as seed for deterministic grouping
    remaining.sort((a, b) => b.lat - a.lat || a.lng - b.lng);
    const seed = remaining.shift();
    const group = [seed];

    while (group.length < size && remaining.length > 0) {
      const last = group[group.length - 1];
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = corridorDistanceKm(last, remaining[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      group.push(remaining.splice(bestIdx, 1)[0]);
    }

    zones.push({
      zoneNumber,
      zoneName: `Night ${zoneNumber} / Zone ${zoneNumber}`,
      sites: group.map((s) => ({ ...s, assignedZone: zoneNumber })),
    });
    zoneNumber++;
  }

  return zones;
}

export const ZONE_COLORS = [
  '#ef4444', // Zone 1: Red
  '#3b82f6', // Zone 2: Blue
  '#10b981', // Zone 3: Emerald Green
  '#f59e0b', // Zone 4: Amber/Orange
  '#a855f7', // Zone 5: Purple
  '#06b6d4', // Zone 6: Cyan
  '#ec4899', // Zone 7: Pink
  '#84cc16', // Zone 8: Lime
  '#f97316', // Zone 9: Deep Orange
  '#14b8a6', // Zone 10: Teal
];

export function getZoneColor(zoneIndex) {
  return ZONE_COLORS[(Math.max(1, zoneIndex) - 1) % ZONE_COLORS.length];
}

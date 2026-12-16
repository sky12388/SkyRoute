import { haversineKm } from './coordinates';

const GEO_CACHE_KEY = 'skyroute_kl_geocache_v1';

function loadGeoCache() {
  try {
    return JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveGeoCache(cache) {
  try {
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Reverse geocode a single lat/lng using OpenStreetMap Nominatim with localStorage cache.
 */
export async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  const cache = loadGeoCache();
  if (cache[key]) return cache[key];

  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17&addressdetails=1`;
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error('Nominatim lookup failed');
  const data = await res.json();
  const addr = data.address || {};
  const road =
    addr.road ||
    addr.pedestrian ||
    addr.residential ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.city_district ||
    data.display_name?.split(',').slice(0, 2).join(', ') ||
    'Unnamed Road';
  const area = addr.suburb || addr.city_district || addr.town || addr.city || '';
  const formatted = area && !road.includes(area) ? `${road}, ${area}` : road;

  cache[key] = formatted;
  saveGeoCache(cache);
  return formatted;
}

export function buildFallbackLegs(stops) {
  if (!stops || stops.length < 2) return [];
  const legs = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const roadKm = Number((haversineKm(stops[i], stops[i + 1]) * 1.35).toFixed(2));
    const min = Math.max(1, Math.round((roadKm / 30) * 60));
    legs.push({
      from: i + 1,
      to: i + 2,
      distanceKm: roadKm,
      durationMin: min,
    });
  }
  return legs;
}

/**
 * Fetch driving route (in given order) from OSRM public API.
 * Returns { coordinates: [[lat, lng], ...], distanceKm, durationMin, legs }.
 */
export async function fetchOsrmRoute(stops) {
  if (!stops || stops.length < 2) {
    return { coordinates: [], distanceKm: 0, durationMin: 0, legs: [] };
  }

  const coordsParam = stops.map((s) => `${s.lng},${s.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coordsParam}?overview=full&geometries=geojson`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('OSRM routing request failed');
  const data = await res.json();
  if (data.code !== 'Ok' || !data.routes?.length) {
    throw new Error(data.message || 'No driving route found');
  }

  const route = data.routes[0];
  const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const legs = (route.legs || []).map((leg, idx) => ({
    from: idx + 1,
    to: idx + 2,
    distanceKm: Number((leg.distance / 1000).toFixed(2)),
    durationMin: Math.max(1, Math.round(leg.duration / 60)),
  }));

  return {
    coordinates,
    distanceKm: Number((route.distance / 1000).toFixed(2)),
    durationMin: Math.max(1, Math.round(route.duration / 60)),
    legs: legs.length ? legs : buildFallbackLegs(stops),
  };
}

function solveExactOpenPath(matrix) {
  const n = matrix.length;
  let bestOrder = Array.from({ length: n }, (_, i) => i);
  let bestCost = Infinity;

  const used = Array(n).fill(false);
  const current = [];

  function dfs(cost) {
    if (cost >= bestCost) return;
    if (current.length === n) {
      bestCost = cost;
      bestOrder = [...current];
      return;
    }
    const prev = current.length > 0 ? current[current.length - 1] : -1;
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const stepCost = prev === -1 ? 0 : matrix[prev]?.[i] ?? 1e9;
      used[i] = true;
      current.push(i);
      dfs(cost + stepCost);
      current.pop();
      used[i] = false;
    }
  }

  dfs(0);
  return bestOrder;
}

function solveTwoOptOpenPath(matrix) {
  const n = matrix.length;
  // Nearest-neighbor starting from 0
  const visited = Array(n).fill(false);
  const order = [0];
  visited[0] = true;
  for (let step = 1; step < n; step++) {
    const last = order[order.length - 1];
    let bestNext = -1;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && (matrix[last]?.[i] ?? 1e9) < bestDist) {
        bestDist = matrix[last][i];
        bestNext = i;
      }
    }
    order.push(bestNext);
    visited[bestNext] = true;
  }

  const pathCost = (arr) => {
    let sum = 0;
    for (let i = 0; i < arr.length - 1; i++) {
      sum += matrix[arr[i]]?.[arr[i + 1]] ?? 1e9;
    }
    return sum;
  };

  let improved = true;
  let bestDist = pathCost(order);
  while (improved) {
    improved = false;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        const d = pathCost(candidate);
        if (d + 1e-6 < bestDist) {
          order.splice(0, n, ...candidate);
          bestDist = d;
          improved = true;
        }
      }
    }
  }
  return order;
}

/**
 * Optimize stop order (open-end shortest path) using OSRM Table API + exact/2-opt solver.
 * Falls back to OSRM Trip API with destination=any&roundtrip=false.
 */
export async function optimizeOsrmTrip(stops) {
  if (!stops || stops.length < 2) {
    return { orderedStops: stops || [], coordinates: [], distanceKm: 0, durationMin: 0, legs: [] };
  }

  const coordsParam = stops.map((s) => `${s.lng},${s.lat}`).join(';');

  try {
    const tableUrl = `https://router.project-osrm.org/table/v1/driving/${coordsParam}?annotations=distance`;
    const tableRes = await fetch(tableUrl);
    if (tableRes.ok) {
      const tableData = await tableRes.json();
      if (tableData.code === 'Ok' && Array.isArray(tableData.distances)) {
        const matrix = tableData.distances;
        const bestIndices =
          stops.length <= 8 ? solveExactOpenPath(matrix) : solveTwoOptOpenPath(matrix);
        const orderedStops = bestIndices.map((idx) => stops[idx]);
        const routeRes = await fetchOsrmRoute(orderedStops);
        return {
          orderedStops,
          ...routeRes,
        };
      }
    }
  } catch {
    // Fall through to OSRM Trip API
  }

  const url = `https://router.project-osrm.org/trip/v1/driving/${coordsParam}?source=first&destination=any&roundtrip=false&overview=full&geometries=geojson`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('OSRM trip optimization failed');
  const data = await res.json();
  if (data.code !== 'Ok' || !data.trips?.length) {
    throw new Error(data.message || 'Trip optimization unavailable');
  }

  const trip = data.trips[0];
  const waypoints = data.waypoints || [];
  const orderedStops = [...stops]
    .map((stop, idx) => ({
      stop,
      order: waypoints[idx]?.waypoint_index ?? idx,
    }))
    .sort((a, b) => a.order - b.order)
    .map((item) => item.stop);

  const coordinates = trip.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  const legs = (trip.legs || []).map((leg, idx) => ({
    from: idx + 1,
    to: idx + 2,
    distanceKm: Number((leg.distance / 1000).toFixed(2)),
    durationMin: Math.max(1, Math.round(leg.duration / 60)),
  }));

  return {
    orderedStops,
    coordinates,
    distanceKm: Number((trip.distance / 1000).toFixed(2)),
    durationMin: Math.max(1, Math.round(trip.duration / 60)),
    legs: legs.length ? legs : buildFallbackLegs(orderedStops),
  };
}

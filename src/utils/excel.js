import * as XLSX from 'xlsx';

const COLUMN_ALIASES = {
  lat: ['lat', 'latitude', 'y', 'lat_dd', 'lintang'],
  lng: ['lng', 'lon', 'long', 'longitude', 'x', 'lng_dd', 'bujur'],
  latLong: ['latlong', 'lat long', 'lat_long', 'lat/long', 'coordinates', 'coord', 'koordinat'],
  siteId: ['site id', 'site_id', 'siteid', 'pole', 'pole id', 'pole_id', 'pemilik rangkaian', 'pemilik', 'rangkaian', 'id', 'index', 'no', 'code'],
  roadName: ['road', 'road name', 'road_name', 'alamat lokasi struktur', 'alamat lokasi', 'alamat', 'jalan', 'street', 'location', 'area'],
  description: ['description', 'desc', 'notes', 'note', 'remarks', 'remark', 'ketinggian struktur', 'ketinggian', 'issue', 'fault'],
  status: ['status', 'state', 'condition', 'keadaan', 'bina'],
  zone: ['zone', 'zon', 'night', 'batch', 'group', 'cluster'],
};

function findColumnKey(headers, aliases) {
  const normalized = headers.map((h) => ({
    raw: h,
    clean: String(h || '')
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, ' '),
  }));

  for (const alias of aliases) {
    const exact = normalized.find((h) => h.clean === alias);
    if (exact) return exact.raw;
  }
  for (const alias of aliases) {
    const partial = normalized.find((h) => h.clean.includes(alias));
    if (partial) return partial.raw;
  }
  return null;
}

/**
 * Parse .xlsx, .xls, or .csv File into normalized site objects.
 */
function extractLatLng(row, latKey, lngKey, latLongKey) {
  if (latKey && lngKey) {
    const lat = parseFloat(String(row[latKey]).replace(/[^\d.-]/g, ''));
    const lng = parseFloat(String(row[lngKey]).replace(/[^\d.-]/g, ''));
    if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  }
  if (latLongKey && row[latLongKey] != null) {
    const m = String(row[latLongKey]).match(/(-?\d{1,3}(?:\.\d+)?)\s*[,;\s\t/|]+\s*(-?\d{1,3}(?:\.\d+)?)/);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
    }
  }
  return null;
}

export async function parseSpreadsheetFile(file) {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('No sheets found in the uploaded file.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (!rows.length) {
    throw new Error('The uploaded file is empty.');
  }

  const headers = Object.keys(rows[0]);
  const latKey = findColumnKey(headers, COLUMN_ALIASES.lat);
  const lngKey = findColumnKey(headers, COLUMN_ALIASES.lng);
  const latLongKey = findColumnKey(headers, COLUMN_ALIASES.latLong);
  const siteIdKey = findColumnKey(headers, COLUMN_ALIASES.siteId);
  const roadKey = findColumnKey(headers, COLUMN_ALIASES.roadName);
  const descKey = findColumnKey(headers, COLUMN_ALIASES.description);
  const statusKey = findColumnKey(headers, COLUMN_ALIASES.status);
  const zoneKey = findColumnKey(headers, COLUMN_ALIASES.zone);

  if ((!latKey || !lngKey) && !latLongKey) {
    throw new Error(
      'Could not auto-detect Latitude/Longitude or LatLong columns. Please include "Latitude" & "Longitude" or "LatLong" headers.'
    );
  }

  const sites = [];
  rows.forEach((row, idx) => {
    const coords = extractLatLng(row, latKey, lngKey, latLongKey);
    if (!coords) return;
    const { lat, lng } = coords;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

    sites.push({
      id: `xls-${idx}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
      siteId: siteIdKey && row[siteIdKey] ? String(row[siteIdKey]).trim() : `SITE-${idx + 1}`,
      lat,
      lng,
      roadName: roadKey && row[roadKey] ? String(row[roadKey]).trim() : '',
      description: descKey && row[descKey] ? String(row[descKey]).trim() : '',
      status: statusKey && row[statusKey] ? String(row[statusKey]).trim() : '',
      zone: zoneKey && row[zoneKey] ? String(row[zoneKey]).trim() : '',
      completed: false,
    });
  });

  if (!sites.length) {
    throw new Error('No valid coordinate rows were found in the file.');
  }

  return sites;
}

/**
 * Fetch and parse a published Google Sheets / CSV URL.
 */
export async function parseSpreadsheetFromUrl(rawUrl) {
  let url = rawUrl.trim();
  if (!url) throw new Error('Please enter a valid URL.');

  // Convert standard Google Sheets /edit link to CSV export link
  const sheetsMatch = url.match(/https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (sheetsMatch && !url.includes('output=csv') && !url.includes('format=csv')) {
    url = `https://docs.google.com/spreadsheets/d/${sheetsMatch[1]}/export?format=csv`;
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch URL (${res.status})`);
  const text = await res.text();
  const workbook = XLSX.read(text, { type: 'string' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) throw new Error('No data found at URL.');
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: '' });
  if (!rows.length) throw new Error('The CSV at that URL is empty.');

  const headers = Object.keys(rows[0]);
  const latKey = findColumnKey(headers, COLUMN_ALIASES.lat);
  const lngKey = findColumnKey(headers, COLUMN_ALIASES.lng);
  const latLongKey = findColumnKey(headers, COLUMN_ALIASES.latLong);
  const siteIdKey = findColumnKey(headers, COLUMN_ALIASES.siteId);
  const roadKey = findColumnKey(headers, COLUMN_ALIASES.roadName);
  const descKey = findColumnKey(headers, COLUMN_ALIASES.description);
  const statusKey = findColumnKey(headers, COLUMN_ALIASES.status);
  const zoneKey = findColumnKey(headers, COLUMN_ALIASES.zone);

  if ((!latKey || !lngKey) && !latLongKey) {
    throw new Error('Could not auto-detect Latitude/Longitude or LatLong columns from URL.');
  }

  const sites = [];
  rows.forEach((row, idx) => {
    const coords = extractLatLng(row, latKey, lngKey, latLongKey);
    if (!coords) return;
    const { lat, lng } = coords;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

    sites.push({
      id: `url-${idx}-${lat.toFixed(5)}-${lng.toFixed(5)}`,
      siteId: siteIdKey && row[siteIdKey] ? String(row[siteIdKey]).trim() : `SITE-${idx + 1}`,
      lat,
      lng,
      roadName: roadKey && row[roadKey] ? String(row[roadKey]).trim() : '',
      description: descKey && row[descKey] ? String(row[descKey]).trim() : '',
      status: statusKey && row[statusKey] ? String(row[statusKey]).trim() : '',
      zone: zoneKey && row[zoneKey] ? String(row[zoneKey]).trim() : '',
      completed: false,
    });
  });

  if (!sites.length) throw new Error('No valid coordinate rows found at URL.');
  return sites;
}

/**
 * Export current route stops to an Excel (.xlsx) file.
 */
export function exportStopsToExcel(
  stops,
  title = 'SkyRoute_KL_WorkOrder',
  summary = null
) {
  const data = stops.map((s, idx) => ({
    'Stop #': idx + 1,
    'Site ID / Pole': s.siteId,
    'Road Name & Area': s.roadName || 'Pending lookup',
    'Description / Notes': s.description || '',
    Latitude: s.lat,
    Longitude: s.lng,
    Zone: s.zone || '',
    Completed: s.completed ? 'YES' : 'NO',
  }));

  const worksheet = XLSX.utils.json_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Route');

  if (summary) {
    const summaryRows = [
      { Metric: 'Batch / Zone', Value: title },
      { Metric: 'Total Stops', Value: stops.length },
      { Metric: 'Total Route Distance (km)', Value: summary.distanceKm },
      { Metric: 'Estimated Drive Time (min)', Value: summary.durationMin },
      { Metric: 'Point A to Point B Span (km)', Value: summary.spanKm },
      { Metric: 'Free Distance Limit (km)', Value: summary.freeLimitKm },
      { Metric: 'Excess Distance (km)', Value: summary.excessKm },
      { Metric: 'Extra Rate (RM/km)', Value: summary.extraRateRm },
      { Metric: 'Estimated Extra Charge (RM)', Value: summary.extraChargeRm.toFixed(2) },
      { Metric: '', Value: '' },
      { Metric: 'Leg Segment', Value: 'Distance (km) / Est. Time (min)' },
      ...(summary.legs || []).map((leg) => ({
        Metric: `Route ${leg.from} -> ${leg.to}`,
        Value: `${leg.distanceKm.toFixed(2)} km (~${leg.durationMin} min)`,
      })),
    ];
    const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary & Legs');
  }

  const safeName = title.replace(/[^a-z0-9_-]/gi, '_');
  XLSX.writeFile(workbook, `${safeName}.xlsx`);
}

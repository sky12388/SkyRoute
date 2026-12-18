import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers } from 'lucide-react';
import { getZoneColor } from '../utils/coordinates';

export default function MapCanvas({
  stops,
  allSites,
  zones = [],
  activeZoneColor = '#f59e0b',
  bulkMode,
  selectedIds,
  onToggleSelectSite,
  onStartFromHere,
  onAddStop,
  gpsLocation,
  onLocateGps,
  routeCoordinates,
  darkMode,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({ markers: null, route: null, osm: null, satellite: null });
  const tempMarkerRef = useRef(null);
  const flyToRef = useRef(null);
  const [mapLayer, setMapLayer] = useState('osm');
  const [mapSearchQuery, setMapSearchQuery] = useState('');
  const [mapSearchResults, setMapSearchResults] = useState([]);
  const [mapSearchLoading, setMapSearchLoading] = useState(false);
  const [mapSearchError, setMapSearchError] = useState('');

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [3.139, 101.6869], // Kuala Lumpur
      zoom: 12,
      zoomControl: true,
      preferCanvas: false, // SVG renderer ensures crisp polylines in Print to PDF
    });

    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
      crossOrigin: 'anonymous',
    });

    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
        crossOrigin: 'anonymous',
      }
    );

    osm.addTo(map);
    const markersGroup = L.layerGroup().addTo(map);
    const routeGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    layersRef.current = { markers: markersGroup, route: routeGroup, osm, satellite };

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      flyToRef.current?.(lat, lng, `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
    });

    const handleResize = () => map.invalidateSize();
    const handlePreparePrint = () => {
      map.invalidateSize({ pan: false });
      const boundsPoints = [];
      markersGroup.eachLayer((layer) => {
        if (layer.getLatLng) boundsPoints.push(layer.getLatLng());
      });
      if (boundsPoints.length > 0) {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [35, 35], maxZoom: 16 });
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('skyroute:prepare-print', handlePreparePrint);
    window.addEventListener('beforeprint', handlePreparePrint);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('skyroute:prepare-print', handlePreparePrint);
      window.removeEventListener('beforeprint', handlePreparePrint);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between OSM and Satellite layers
  useEffect(() => {
    const map = mapRef.current;
    const { osm, satellite } = layersRef.current;
    if (!map || !osm || !satellite) return;

    if (mapLayer === 'osm') {
      if (map.hasLayer(satellite)) map.removeLayer(satellite);
      if (!map.hasLayer(osm)) osm.addTo(map);
    } else {
      if (map.hasLayer(osm)) map.removeLayer(osm);
      if (!map.hasLayer(satellite)) satellite.addTo(map);
    }
  }, [mapLayer]);

  // Render markers and route polyline
  useEffect(() => {
    const map = mapRef.current;
    const { markers, route } = layersRef.current;
    if (!map || !markers || !route) return;

    markers.clearLayers();
    route.clearLayers();

    const boundsPoints = [];

    // Mode: Show All Zones (Color-Coded)
    if (bulkMode === 'all' && zones.length > 0) {
      zones.forEach((zone) => {
        const zColor = getZoneColor(zone.zoneNumber);
        const latLngs = zone.sites.map((s) => [s.lat, s.lng]);

        if (latLngs.length > 1) {
          L.polyline(latLngs, {
            color: zColor,
            weight: 4,
            opacity: 0.85,
          }).addTo(route);
        }

        zone.sites.forEach((site, idx) => {
          const num = idx + 1;
          const icon = L.divIcon({
            className: 'skyroute-pin',
            html: `<div style="background:${zColor};color:#ffffff;font-weight:800;font-size:11px;width:24px;height:24px;border-radius:9999px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 5px rgba(0,0,0,0.45);">${num}</div>`,
            iconSize: [24, 24],
            iconAnchor: [12, 12],
          });

          const marker = L.marker([site.lat, site.lng], { icon });
          marker.bindPopup(
            `<div style="color:#0f172a;font-size:12px;line-height:1.4;">
              <strong>${zone.zoneName} — #${num}</strong><br/>
              <strong>${site.siteId}</strong><br/>
              ${site.roadName || 'Road lookup pending'}<br/>
              <span style="color:#475569;">${site.lat.toFixed(6)}, ${site.lng.toFixed(6)}</span>
              ${onStartFromHere ? `<br/><button type="button" data-start-here="${site.id}" style="margin-top:6px;padding:4px 8px;border-radius:6px;background:#0284c7;color:#fff;font-weight:700;font-size:11px;border:none;cursor:pointer;width:100%;">Start From Here</button>` : ''}
            </div>`
          );
          if (onStartFromHere) {
            marker.on('popupopen', (e) => {
              const btn = e.popup.getElement()?.querySelector(`[data-start-here="${site.id}"]`);
              if (btn) {
                btn.onclick = () => {
                  marker.closePopup();
                  onStartFromHere(site);
                };
              }
            });
          }
          marker.addTo(markers);
          boundsPoints.push([site.lat, site.lng]);
        });
      });
    } else if (bulkMode === 'manual') {
      allSites.forEach((site) => {
        const isSelected = selectedIds.has(site.id);
        const color = isSelected ? '#f59e0b' : '#64748b';

        const marker = L.circleMarker([site.lat, site.lng], {
          radius: isSelected ? 9 : 7,
          color: '#ffffff',
          weight: isSelected ? 2.5 : 1.5,
          fillColor: color,
          fillOpacity: isSelected ? 1 : 0.85,
        });

        marker.bindTooltip(
          `<strong>${site.siteId}</strong>${site.roadName ? `<br/>${site.roadName}` : ''}`,
          { direction: 'top' }
        );
        marker.on('click', () => onToggleSelectSite(site.id));
        marker.addTo(markers);
        boundsPoints.push([site.lat, site.lng]);
      });
    }

    // Draw numbered pins for active route stops (Single Zone / Quick Paste / Manual Pick)
    if (bulkMode !== 'all') {
      stops.forEach((stop, idx) => {
        const num = stop.isPointX ? 'X' : idx + 1;
        const bg = stop.isPointX ? '#0284c7' : stop.completed ? '#10b981' : activeZoneColor;
        const icon = L.divIcon({
          className: 'skyroute-pin',
          html: `<div style="background:${bg};color:#ffffff;font-weight:800;font-size:12px;width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.45);">${num}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });

        const marker = L.marker([stop.lat, stop.lng], { icon });
        marker.bindPopup(
          `<div style="color:#0f172a;font-size:12px;line-height:1.4;">
            <strong>#${num} ${stop.siteId}</strong><br/>
            ${stop.roadName || 'Road lookup pending'}<br/>
            <span style="color:#475569;">${stop.lat.toFixed(6)}, ${stop.lng.toFixed(6)}</span>
            ${onStartFromHere ? `<br/><button type="button" data-start-here="${stop.id}" style="margin-top:6px;padding:4px 8px;border-radius:6px;background:#0284c7;color:#fff;font-weight:700;font-size:11px;border:none;cursor:pointer;width:100%;">Start From Here</button>` : ''}
          </div>`
        );
        if (onStartFromHere) {
          marker.on('popupopen', (e) => {
            const btn = e.popup.getElement()?.querySelector(`[data-start-here="${stop.id}"]`);
            if (btn) {
              btn.onclick = () => {
                marker.closePopup();
                onStartFromHere(stop);
              };
            }
          });
        }
        marker.addTo(markers);
        boundsPoints.push([stop.lat, stop.lng]);
      });

      // Draw OSRM driving route polyline
      if (routeCoordinates && routeCoordinates.length > 1) {
        L.polyline(routeCoordinates, {
          color: '#38bdf8',
          weight: 5,
          opacity: 0.9,
        }).addTo(route);
      }
    }

    if (gpsLocation) {
      L.circle([gpsLocation.lat, gpsLocation.lng], {
        radius: 120,
        color: '#38bdf8',
        weight: 1,
        fillColor: '#38bdf8',
        fillOpacity: 0.2,
      }).addTo(markers);
      L.circleMarker([gpsLocation.lat, gpsLocation.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#0284c7',
        fillOpacity: 1,
      })
        .bindPopup('<strong>You Are Here (GPS)</strong>')
        .addTo(markers);
      if (boundsPoints.length === 0) {
        map.setView([gpsLocation.lat, gpsLocation.lng], 15);
      } else {
        boundsPoints.push([gpsLocation.lat, gpsLocation.lng]);
      }
    }

    if (boundsPoints.length > 0) {
      const bounds = L.latLngBounds(boundsPoints);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
    }
  }, [stops, allSites, zones, activeZoneColor, bulkMode, selectedIds, routeCoordinates, onToggleSelectSite, onStartFromHere, gpsLocation]);

  const flyToLocation = (lat, lng, label) => {
    const map = mapRef.current;
    if (!map) return;
    if (tempMarkerRef.current) {
      tempMarkerRef.current.remove();
      tempMarkerRef.current = null;
    }
    map.flyTo([lat, lng], 17);
    const popupEl = document.createElement('div');
    popupEl.className = 'text-xs min-w-[160px] space-y-1.5';
    const title = document.createElement('div');
    title.className = 'font-bold text-slate-900';
    title.textContent = label;
    popupEl.appendChild(title);

    const btnRow = document.createElement('div');
    btnRow.className = 'flex gap-1.5 pt-1';

    if (onStartFromHere) {
      const btn1 = document.createElement('button');
      btn1.type = 'button';
      btn1.className = 'rounded bg-sky-500 px-2 py-1 text-[11px] font-bold text-slate-950 hover:bg-sky-400 cursor-pointer';
      btn1.textContent = 'Set as Stop 1';
      btn1.onclick = () => {
        onStartFromHere({ lat, lng, label, roadName: label });
        tempMarkerRef.current?.closePopup();
      };
      btnRow.appendChild(btn1);
    }

    if (onAddStop) {
      const btn2 = document.createElement('button');
      btn2.type = 'button';
      btn2.className = 'rounded bg-amber-500 px-2 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer';
      btn2.textContent = '+ Add Stop';
      btn2.onclick = () => {
        onAddStop({ lat, lng, label, roadName: label });
        tempMarkerRef.current?.closePopup();
      };
      btnRow.appendChild(btn2);
    }

    popupEl.appendChild(btnRow);
    tempMarkerRef.current = L.marker([lat, lng]).addTo(map).bindPopup(popupEl).openPopup();
  };
  flyToRef.current = flyToLocation;

  const handleMapSearch = async (e) => {
    e.preventDefault();
    const q = mapSearchQuery.trim();
    if (!q) return;
    setMapSearchError('');
    setMapSearchResults([]);

    const coordMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coordMatch) {
      const lat = parseFloat(coordMatch[1]);
      const lng = parseFloat(coordMatch[2]);
      flyToLocation(lat, lng, `${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      return;
    }

    const qLower = q.toLowerCase();
    const localMatches = (allSites || [])
      .filter(
        (s) =>
          (s.roadName || '').toLowerCase().includes(qLower) ||
          (s.siteId || '').toLowerCase().includes(qLower) ||
          (s.postcode || '').toString().toLowerCase().includes(qLower)
      )
      .slice(0, 5);

    if (localMatches.length === 1) {
      const m = localMatches[0];
      flyToLocation(m.lat, m.lng, m.roadName || m.siteId || q);
      return;
    }
    if (localMatches.length > 1) {
      setMapSearchResults(
        localMatches.map((m) => ({
          lat: m.lat,
          lng: m.lng,
          label: `${m.siteId ? `${m.siteId} - ` : ''}${m.roadName || m.postcode || 'Pole'}`,
        }))
      );
      return;
    }

    setMapSearchLoading(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=my&limit=5&q=${encodeURIComponent(q)}`
      );
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) {
        setMapSearchError('No location found');
      } else if (data.length === 1) {
        flyToLocation(parseFloat(data[0].lat), parseFloat(data[0].lon), data[0].display_name);
      } else {
        setMapSearchResults(
          data.map((d) => ({
            lat: parseFloat(d.lat),
            lng: parseFloat(d.lon),
            label: d.display_name,
          }))
        );
      }
    } catch {
      setMapSearchError('Search failed');
    } finally {
      setMapSearchLoading(false);
    }
  };

  return (
    <div className="relative h-full w-full min-h-[260px] print-map-box">
      <div className="no-print absolute bottom-7 right-3 z-[400] flex flex-col items-end gap-1 max-w-[calc(100%-24px)]">
        {(mapSearchResults.length > 0 || mapSearchError) && (
          <div className="w-64 sm:w-72 rounded-lg bg-white/95 shadow-lg border border-slate-300 overflow-hidden text-xs text-slate-900">
            {mapSearchError ? (
              <div className="px-2.5 py-1.5 text-rose-600 font-semibold">{mapSearchError}</div>
            ) : (
              mapSearchResults.map((item, idx) => (
                <button
                  key={`${item.lat}-${item.lng}-${idx}`}
                  type="button"
                  onClick={() => {
                    flyToLocation(item.lat, item.lng, item.label);
                    setMapSearchResults([]);
                  }}
                  className="w-full text-left px-2.5 py-1.5 hover:bg-sky-50 border-b last:border-b-0 border-slate-200 truncate cursor-pointer"
                  title={item.label}
                >
                  {item.label}
                </button>
              ))
            )}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <form onSubmit={handleMapSearch} className="relative flex items-center">
            <input
              type="text"
              value={mapSearchQuery}
              onChange={(e) => setMapSearchQuery(e.target.value)}
              placeholder="Road (5/32a) or Lat, Lng..."
              className="w-40 sm:w-52 rounded-full bg-white/95 pl-3 pr-12 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 shadow-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
            {mapSearchQuery && (
              <button
                type="button"
                onClick={() => {
                  setMapSearchQuery('');
                  setMapSearchResults([]);
                  setMapSearchError('');
                }}
                aria-label="Clear map search"
                className="absolute right-7 text-slate-400 hover:text-slate-700 text-sm font-bold leading-none cursor-pointer"
              >
                ×
              </button>
            )}
            <button
              type="submit"
              disabled={mapSearchLoading}
              aria-label="Search map"
              className="absolute right-1.5 rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-sky-400 cursor-pointer disabled:opacity-50"
            >
              {mapSearchLoading ? '...' : 'Go'}
            </button>
          </form>
          {onLocateGps && (
            <button
              type="button"
              onClick={onLocateGps}
              className="shrink-0 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold text-slate-900 shadow-lg border border-slate-300 hover:bg-sky-50 cursor-pointer"
              title="Center map on my GPS location"
            >
              📍 My GPS
            </button>
          )}
        </div>
      </div>
      <div
        ref={containerRef}
        className={`h-full w-full z-0 ${darkMode ? 'bg-slate-900' : 'bg-slate-200'}`}
      />
      <button
        type="button"
        onClick={() => setMapLayer((prev) => (prev === 'osm' ? 'satellite' : 'osm'))}
        className="no-print absolute top-3 right-3 z-[400] flex items-center gap-1.5 rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-semibold text-white shadow-lg ring-1 ring-white/15 backdrop-blur hover:bg-slate-800 cursor-pointer"
        title="Toggle OpenStreetMap / Satellite"
      >
        <Layers className="h-4 w-4 text-amber-400" />
        {mapLayer === 'osm' ? 'Satellite' : 'Street Map'}
      </button>
    </div>
  );
}

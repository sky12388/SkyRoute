import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

export default function PrintJobSheet({
  stops,
  routeCoordinates = [],
  batchTitle,
  distanceKm,
  durationMin,
  legs = [],
  spanKm = 0,
  freeLimitKm = 9.5,
  extraRateRm = 4.0,
  excessKm = 0,
  extraChargeRm = 0,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const layerGroupRef = useRef(null);
  const hasTriggeredPrintRef = useRef(false);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [3.139, 101.6869],
      zoom: 12,
      zoomControl: false,
      attributionControl: false,
      preferCanvas: false,
    });

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: 'anonymous',
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const handleAfterPrint = () => {
      hasTriggeredPrintRef.current = false;
      setPreparing(false);
    };

    const handlePreparePrint = () => {
      if (hasTriggeredPrintRef.current) return;
      setPreparing(true);
      requestAnimationFrame(() => {
        setTimeout(() => {
          map.invalidateSize(true);
          const pts = [];
          group.eachLayer((layer) => {
            if (layer.getLatLng) pts.push(layer.getLatLng());
          });
          if (pts.length > 0) {
            map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 16 });
          }
          let checkTimer = null;
          let fallbackTimer = null;
          const onTileLoad = () => {
            checkTimer = setTimeout(checkTiles, 50);
          };
          const doPrint = () => {
            if (hasTriggeredPrintRef.current) return;
            hasTriggeredPrintRef.current = true;
            if (checkTimer) clearTimeout(checkTimer);
            if (fallbackTimer) clearTimeout(fallbackTimer);
            tileLayerRef.current?.off('load', onTileLoad);
            window.print();
          };
          const start = Date.now();
          const checkTiles = () => {
            if (hasTriggeredPrintRef.current) return;
            const imgs = Array.from(mapContainerRef.current?.querySelectorAll('img') || []);
            const allLoaded = imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
            if (allLoaded || Date.now() - start >= 2000) {
              doPrint();
            } else {
              checkTimer = setTimeout(checkTiles, 80);
            }
          };
          tileLayerRef.current?.on('load', onTileLoad);
          checkTimer = setTimeout(checkTiles, 150);
          fallbackTimer = setTimeout(doPrint, 2000);
        }, 50);
      });
    };

    window.addEventListener('skyroute:prepare-print', handlePreparePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('skyroute:prepare-print', handlePreparePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      hasTriggeredPrintRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPoints = [];

    if (routeCoordinates.length > 1) {
      L.polyline(routeCoordinates, {
        color: '#0284c7',
        weight: 4,
        opacity: 0.9,
      }).addTo(group);
    }

    stops.forEach((stop, idx) => {
      const num = idx + 1;
      const icon = L.divIcon({
        className: 'skyroute-print-pin',
        html: `<div style="background:#f59e0b;color:#0f172a;font-weight:800;font-size:11px;width:24px;height:24px;border-radius:9999px;display:flex;align-items:center;justify-content:center;border:2px solid #000000;">${num}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([stop.lat, stop.lng], { icon }).addTo(group);
      boundsPoints.push([stop.lat, stop.lng]);
    });

    if (boundsPoints.length > 0) {
      map.invalidateSize({ pan: false });
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [30, 30], maxZoom: 16 });
    }
  }, [stops, routeCoordinates]);

  const today = new Date().toLocaleDateString('en-MY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div
      className={`${
        preparing ? 'fixed top-0 left-0 -z-50 pointer-events-none block' : 'hidden'
      } print:static print:z-auto print:block bg-white text-black mt-2 print-only`}
    >
      <div className="border-b-2 border-black pb-3 mb-4">
        <h1 className="text-lg font-extrabold tracking-tight uppercase">
          SKY WALKER CONSORTIUM — NIGHT SHIFT ROUTE &amp; WORK ORDER
        </h1>
        <div className="mt-2 grid grid-cols-4 gap-2 text-xs">
          <div>
            <span className="font-semibold">Zone / Batch:</span> {batchTitle}
          </div>
          <div>
            <span className="font-semibold">Date:</span> {today}
          </div>
          <div>
            <span className="font-semibold">Total Stops:</span> {stops.length} Stops
          </div>
          <div>
            <span className="font-semibold">Route:</span> {distanceKm} km (~{durationMin} min)
          </div>
        </div>
      </div>

      {/* Dedicated Print-Only Map */}
      <div
        ref={mapContainerRef}
        style={{
          width: '100%',
          maxWidth: '720px',
          height: '340px',
          margin: '0 auto 12px auto',
          overflow: 'hidden',
          display: 'block',
        }}
        className="border border-black"
      />

      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-100 text-left">
            <th className="border border-black px-2 py-1.5 w-12 text-center">Stop #</th>
            <th className="border border-black px-2 py-1.5 w-24">Site ID / Pole</th>
            <th className="border border-black px-2 py-1.5">Road Name &amp; Area</th>
            <th className="border border-black px-2 py-1.5">Description / Notes</th>
            <th className="border border-black px-2 py-1.5 w-36">Coordinates (Lat, Long)</th>
            <th className="border border-black px-2 py-1.5 w-16 text-center">Done</th>
          </tr>
        </thead>
        <tbody>
          {stops.map((stop, idx) => (
            <tr key={stop.id} className="break-inside-avoid">
              <td className="border border-black px-2 py-1.5 text-center font-bold">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-semibold">
                {stop.siteId}
              </td>
              <td className="border border-black px-2 py-1.5">
                {stop.roadName || '—'}
              </td>
              <td className="border border-black px-2 py-1.5">
                {stop.description && stop.description.trim().toLowerCase() !== 'sudah dibina'
                  ? stop.description
                  : '—'}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono text-[10px]">
                {stop.lat.toFixed(6)}, {stop.lng.toFixed(6)}
              </td>
              <td className="border border-black px-2 py-1.5 text-center font-mono">
                {stop.completed ? '[X]' : '[ ]'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Leg-by-Leg & Skylift Surcharge Summary */}
      <div className="mt-4 grid grid-cols-2 gap-4 break-inside-avoid">
        <div className="border border-black p-2.5">
          <h2 className="text-xs font-bold uppercase border-b border-black pb-1 mb-1.5">
            Route Distance Summary (Leg-by-Leg)
          </h2>
          {legs.length > 0 ? (
            <ul className="space-y-0.5 text-[11px]">
              {legs.map((leg) => (
                <li key={`${leg.from}-${leg.to}`} className="flex justify-between">
                  <span>
                    Route {leg.from} &rarr; {leg.to}:
                  </span>
                  <span className="font-mono font-semibold">
                    {leg.distanceKm.toFixed(2)} km (~{leg.durationMin} min)
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-slate-600">Single stop or no legs</p>
          )}
          <div className="mt-1.5 pt-1 border-t border-black flex justify-between text-[11px]">
            <span>Point A &rarr; Point B Span:</span>
            <span className="font-mono font-semibold">{spanKm.toFixed(2)} km</span>
          </div>
        </div>

        <div className="border border-black p-2.5">
          <h2 className="text-xs font-bold uppercase border-b border-black pb-1 mb-1.5">
            Skylift Distance Limit &amp; Extra Charge
          </h2>
          <div className="space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span>Total Route Distance:</span>
              <span className="font-mono font-bold">{distanceKm.toFixed(2)} km</span>
            </div>
            <div className="flex justify-between">
              <span>Free Distance Limit:</span>
              <span className="font-mono">{freeLimitKm.toFixed(1)} km</span>
            </div>
            <div className="flex justify-between">
              <span>Excess Distance (@ RM {extraRateRm.toFixed(2)}/km):</span>
              <span className="font-mono">{excessKm.toFixed(2)} km</span>
            </div>
            <div className="mt-1.5 pt-1 border-t border-black flex justify-between font-bold text-xs">
              <span>
                {excessKm > 0
                  ? `Exceeds ${freeLimitKm.toFixed(1)} km:`
                  : `Within ${freeLimitKm.toFixed(1)} km Free Limit:`}
              </span>
              <span className="font-mono">
                {excessKm > 0 ? `+RM ${extraChargeRm.toFixed(2)}` : 'RM 0.00 Extra'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

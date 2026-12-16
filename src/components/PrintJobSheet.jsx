export default function PrintJobSheet({
  stops,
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
  const today = new Date().toLocaleDateString('en-MY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="hidden print:block bg-white text-black mt-4">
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
                {stop.description || '—'}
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

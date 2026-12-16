import { ArrowDown, ArrowUp, CheckCircle2, Circle, ExternalLink, MapPin, Navigation } from 'lucide-react';

export default function StopCard({
  stop,
  index,
  isFirst,
  isLast,
  onMoveUp,
  onMoveDown,
  onToggleComplete,
  onUpdateStop,
  onAddNearest4,
  darkMode,
}) {
  const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lng}`;
  const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${stop.lat},${stop.lng}`;

  return (
    <div
      className={`rounded-xl border p-3 transition-colors ${
        stop.completed
          ? darkMode
            ? 'border-emerald-500/40 bg-emerald-950/20'
            : 'border-emerald-300 bg-emerald-50'
          : darkMode
          ? 'border-slate-800 bg-slate-900/80'
          : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
              stop.completed
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-amber-400 text-slate-950'
            }`}
          >
            {index + 1}
          </span>
          <input
            type="text"
            value={stop.siteId}
            onChange={(e) => onUpdateStop(stop.id, { siteId: e.target.value })}
            className={`w-28 rounded px-1.5 py-0.5 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-amber-400 ${
              darkMode
                ? 'bg-slate-800 text-slate-100'
                : 'bg-slate-100 text-slate-900'
            }`}
            aria-label="Site ID or Pole ID"
          />
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onMoveUp}
            disabled={isFirst}
            title="Move Up"
            className={`rounded p-1 disabled:opacity-30 cursor-pointer ${
              darkMode ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={isLast}
            title="Move Down"
            className={`rounded p-1 disabled:opacity-30 cursor-pointer ${
              darkMode ? 'text-slate-400 hover:bg-slate-800 hover:text-white' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onToggleComplete(stop.id)}
          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium cursor-pointer ${
            stop.completed
              ? 'bg-emerald-500/20 text-emerald-400'
              : darkMode
              ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          {stop.completed ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Circle className="h-3.5 w-3.5" />
          )}
            {stop.completed ? 'Done' : 'Mark Done'}
          </button>
        </div>
      </div>

      <div className="mt-2 space-y-1.5">
        <div className="flex items-start gap-1.5 text-xs">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className={darkMode ? 'text-slate-200 font-medium' : 'text-slate-800 font-medium'}>
            {stop.roadName || 'Looking up road name...'}
          </span>
        </div>

        <input
          type="text"
          value={
            stop.description && stop.description.trim().toLowerCase() !== 'sudah dibina'
              ? stop.description
              : ''
          }
          placeholder="Add pole notes / fault description..."
          onChange={(e) => onUpdateStop(stop.id, { description: e.target.value })}
          className={`w-full rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400 ${
            darkMode
              ? 'border-slate-700 bg-slate-950/60 text-slate-200 placeholder:text-slate-500'
              : 'border-slate-200 bg-slate-50 text-slate-800 placeholder:text-slate-400'
          }`}
        />
        {onAddNearest4 && (
          <button
            type="button"
            onClick={onAddNearest4}
            className="mt-1.5 w-full rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
          >
            + Add Nearest 4
          </button>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="font-mono text-[11px] text-slate-400">
            {stop.lat.toFixed(6)}, {stop.lng.toFixed(6)}
          </span>

          <div className="flex items-center gap-2">
            <a
              href={streetViewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-sky-400 hover:bg-sky-500/10"
            >
              <ExternalLink className="h-3 w-3" />
              Street View
            </a>
            <a
              href={gmapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
            >
              <Navigation className="h-3 w-3" />
              Navigate
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

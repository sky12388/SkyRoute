import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Tesseract from 'tesseract.js';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Moon,
  Printer,
  Route,
  Sparkles,
  Sun,
  Upload,
} from 'lucide-react';
import MapCanvas from './components/MapCanvas';
import StopCard from './components/StopCard';
import PrintJobSheet from './components/PrintJobSheet';
import {
  autoSplitIntoZones,
  corridorDistanceKm,
  getZoneColor,
  haversineKm,
  parseCoordinateLines,
} from './utils/coordinates';
import { exportStopsToExcel, parseSpreadsheetFile, parseSpreadsheetFromUrl } from './utils/excel';
import { buildFallbackLegs, fetchOsrmRoute, optimizeOsrmTrip, reverseGeocode } from './utils/routing';

const COMPLETED_STORAGE_KEY = 'skyroute_kl_completed_v1';
const DATASET_STORAGE_KEY = 'skyroute_kl_dataset_v1';

const SAMPLE_PASTE = `3.14709888, 101.70561203 | POLE-BB-01 | Lampu malap
3.14891200, 101.71124500 | POLE-BB-02 | Tidak menyala
3.15145000, 101.71482000 | POLE-KLCC-03 | Wayar terdedah
3.14420000, 101.70850000 | POLE-PR-04 | Timer rosak`;

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState('paste'); // 'paste' | 'bulk'
  const [pasteRows, setPasteRows] = useState(['', '', '', '', '']);
  const [nearbyCount, setNearbyCount] = useState(4);
  const [masterSites, setMasterSites] = useState([]);
  const [visitorCount, setVisitorCount] = useState(null);
  const [ipInfo, setIpInfo] = useState(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackName, setFeedbackName] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackSent, setFeedbackSent] = useState(false);

  const [stops, setStops] = useState([]);
  const [pointXInput, setPointXInput] = useState('');
  const [bulkSearchQuery, setBulkSearchQuery] = useState('');
  const [pointXCount, setPointXCount] = useState(5);
  const [pointXError, setPointXError] = useState('');
  const [gpsLocation, setGpsLocation] = useState(null);
  const [manualInput, setManualInput] = useState('');
  const [manualNearbyCount, setManualNearbyCount] = useState(5);
  const [manualError, setManualError] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [allSites, setAllSites] = useState(() => {
    try {
      const saved = localStorage.getItem(DATASET_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [csvUrl, setCsvUrl] = useState('');
  const [mobileView, setMobileView] = useState('list'); // 'list' | 'map'
  const [bulkMode, setBulkMode] = useState('zones'); // 'all' | 'zones' | 'manual'
  const [polesPerNight, setPolesPerNight] = useState(5);
  const [excludeBelumDibina, setExcludeBelumDibina] = useState(true);
  const [activeZoneIdx, setActiveZoneIdx] = useState(0);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const [routeCoordinates, setRouteCoordinates] = useState([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [durationMin, setDurationMin] = useState(0);
  const [legs, setLegs] = useState([]);
  const [freeLimitKm, setFreeLimitKm] = useState(9.5);
  const [extraRateRm, setExtraRateRm] = useState(4.0);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}master-poles.csv`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((csvText) => {
        if (!csvText) return;
        const lines = csvText.split(/\r?\n/).slice(1).filter(Boolean);
        const parsed = lines
          .map((line, idx) => {
            const cols = line.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
            const clean = (v) => String(v || '').replace(/^"|"$/g, '').trim();
            const lat = parseFloat(clean(cols[1]));
            const lng = parseFloat(clean(cols[2]));
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return {
              id: `master-${idx}`,
              siteId: clean(cols[0]) || `POLE-${idx + 1}`,
              lat,
              lng,
              roadName: clean(cols[3]),
              description: clean(cols[4]),
              completed: false,
            };
          })
          .filter(Boolean);
        if (parsed.length > 0) setMasterSites(parsed);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  // Persist allSites to localStorage for offline PWA usage
  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}master-poles.csv`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((csvText) => {
        if (!csvText) return;
        const lines = csvText.split(/\r?\n/).slice(1).filter(Boolean);
        const parsed = lines
          .map((line, idx) => {
            const cols = line.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
            const clean = (v) => String(v || '').replace(/^"|"$/g, '').trim();
            const lat = parseFloat(clean(cols[1]));
            const lng = parseFloat(clean(cols[2]));
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return {
              id: `master-${idx}`,
              siteId: clean(cols[0]) || `POLE-${idx + 1}`,
              lat,
              lng,
              roadName: clean(cols[3]),
              description: clean(cols[4]),
              completed: false,
            };
          })
          .filter(Boolean);
        if (parsed.length > 0) setMasterSites(parsed);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      if (allSites.length > 0) {
        localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(allSites));
      } else {
        localStorage.removeItem(DATASET_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [allSites]);

  // Filter out 'Belum Dibina' poles if enabled
  const filteredSites = useMemo(() => {
    if (!excludeBelumDibina) return allSites;
    return allSites.filter((s) => {
      const text = `${s.status || ''} ${s.description || ''} ${s.zone || ''} ${s.siteId || ''}`.toLowerCase();
      return !text.includes('belum dibina');
    });
  }, [allSites, excludeBelumDibina]);

  const bulkSearchFilteredSites = useMemo(() => {
    const q = bulkSearchQuery.trim().toLowerCase();
    if (!q) return filteredSites;
    return filteredSites.filter((s) => {
      return (
        (s.roadName || '').toLowerCase().includes(q) ||
        (s.siteId || '').toLowerCase().includes(q) ||
        (s.owner || '').toLowerCase().includes(q) ||
        (s.postcode || '').toString().toLowerCase().includes(q)
      );
    });
  }, [filteredSites, bulkSearchQuery]);

  const completedCount = useMemo(
    () => filteredSites.filter((s) => s.completed).length,
    [filteredSites]
  );

  // Compute zones from uncompleted filteredSites
  const zones = useMemo(() => {
    const pendingSites = filteredSites.filter((s) => !s.completed);
    return autoSplitIntoZones(pendingSites, polesPerNight);
  }, [filteredSites, polesPerNight]);

  // Helper to apply saved completed state from localStorage
  const applySavedCompleted = useCallback((list) => {
    try {
      const saved = JSON.parse(localStorage.getItem(COMPLETED_STORAGE_KEY) || '{}');
      return list.map((s) => ({
        ...s,
        completed: Boolean(saved[s.id] ?? s.completed),
      }));
    } catch {
      return list;
    }
  }, []);

  // Automatically reverse-geocode stops missing roadName (throttled)
  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}master-poles.csv`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((csvText) => {
        if (!csvText) return;
        const lines = csvText.split(/\r?\n/).slice(1).filter(Boolean);
        const parsed = lines
          .map((line, idx) => {
            const cols = line.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
            const clean = (v) => String(v || '').replace(/^"|"$/g, '').trim();
            const lat = parseFloat(clean(cols[1]));
            const lng = parseFloat(clean(cols[2]));
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return {
              id: `master-${idx}`,
              siteId: clean(cols[0]) || `POLE-${idx + 1}`,
              lat,
              lng,
              roadName: clean(cols[3]),
              description: clean(cols[4]),
              completed: false,
            };
          })
          .filter(Boolean);
        if (parsed.length > 0) setMasterSites(parsed);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    const missing = stops.filter((s) => !s.roadName);
    if (!missing.length) return;

    (async () => {
      for (const stop of missing) {
        if (cancelled) break;
        try {
          const road = await reverseGeocode(stop.lat, stop.lng);
          if (cancelled) break;
          setStops((prev) =>
            prev.map((p) => (p.id === stop.id ? { ...p, roadName: road } : p))
          );
          // Polite delay for Nominatim public API
          await new Promise((r) => setTimeout(r, 350));
        } catch {
          // Ignore individual lookup failures
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [stops]);

  const spanKm = useMemo(() => {
    if (stops.length < 2) return 0;
    return Number(haversineKm(stops[0], stops[stops.length - 1]).toFixed(2));
  }, [stops]);

  const excessKm = useMemo(() => {
    return Math.max(0, Number((distanceKm - freeLimitKm).toFixed(2)));
  }, [distanceKm, freeLimitKm]);

  const extraChargeRm = useMemo(() => {
    return Number((excessKm * extraRateRm).toFixed(2));
  }, [excessKm, extraRateRm]);

  const computeRoute = useCallback(async (targetStops, optimize = false) => {
    if (!targetStops || targetStops.length < 2) {
      setRouteCoordinates([]);
      setDistanceKm(0);
      setDurationMin(0);
      setLegs([]);
      return;
    }
    setLoadingRoute(true);
    setStatusMsg(optimize ? 'Optimizing shortest driving order (OSRM)...' : 'Fetching road route...');
    try {
      if (optimize) {
        const res = await optimizeOsrmTrip(targetStops);
        setStops(res.orderedStops);
        setRouteCoordinates(res.coordinates);
        setDistanceKm(res.distanceKm);
        setDurationMin(res.durationMin);
        setLegs(res.legs || []);
        setStatusMsg(`Optimized ${res.orderedStops.length} stops (${res.distanceKm} km, ~${res.durationMin} min)`);
      } else {
        const res = await fetchOsrmRoute(targetStops);
        setRouteCoordinates(res.coordinates);
        setDistanceKm(res.distanceKm);
        setDurationMin(res.durationMin);
        setLegs(res.legs || []);
        setStatusMsg(`Route ready: ${res.distanceKm} km (~${res.durationMin} min)`);
      }
    } catch (err) {
      const fallback = buildFallbackLegs(targetStops);
      const totalFallbackKm = Number(
        fallback.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(2)
      );
      const totalFallbackMin = fallback.reduce((sum, l) => sum + l.durationMin, 0);
      setLegs(fallback);
      setDistanceKm(totalFallbackKm);
      setDurationMin(totalFallbackMin);
      setStatusMsg(`Offline fallback (${totalFallbackKm} km): ${err.message}`);
    } finally {
      setLoadingRoute(false);
    }
  }, []);

  const handleFill4Nearby = async () => {
    const parsedStop1 = parseCoordinateLines(pasteRows[0] || '');
    if (!parsedStop1.length) {
      const msg = 'Please enter a valid coordinate in Stop 1 first.';
      setStatusMsg(msg);
      window.alert(msg);
      return;
    }
    const anchor = parsedStop1[0];

    let availableSites = filteredSites.length ? filteredSites : allSites;
    if (!availableSites.length) {
      try {
        const saved = localStorage.getItem(DATASET_STORAGE_KEY);
        if (saved) availableSites = JSON.parse(saved);
      } catch {
        // ignore storage errors
      }
    }
    if ((!availableSites || !availableSites.length) && masterSites.length) {
      availableSites = masterSites;
    }
    if (!availableSites || !availableSites.length) {
      const msg = 'Master DB not loaded yet. Please upload a CSV/Excel file first.';
      setStatusMsg(msg);
      window.alert(msg);
      return;
    }

    const toRad = (deg) => (deg * Math.PI) / 180;
    const haversineKm = (a, b) => {
      const R = 6371;
      const dLat = toRad(b.lat - a.lat);
      const dLng = toRad(b.lng - a.lng);
      const s1 = Math.sin(dLat / 2);
      const s2 = Math.sin(dLng / 2);
      const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
      return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    };

    const count = Math.max(1, Math.min(25, Number(nearbyCount) || 4));
    const nearestN = availableSites
      .filter((s) => !s.completed && !(Math.abs(s.lat - anchor.lat) < 1e-6 && Math.abs(s.lng - anchor.lng) < 1e-6))
      .map((s) => ({ site: s, dist: haversineKm(anchor, s) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, count)
      .map((item) => item.site);

    if (!nearestN.length) {
      setStatusMsg('No nearby uncompleted poles found.');
      return;
    }

    const filledRows = [
      pasteRows[0],
      ...nearestN.map((s) => `${s.lat.toFixed(6)}, ${s.lng.toFixed(6)}`),
    ];
    while (filledRows.length < 5) filledRows.push('');
    setPasteRows(filledRows);
    const allStops = [anchor, ...nearestN];
    setStops(allStops);
    await computeRoute(allStops, true);
  };

  // Mode A: Quick Paste -> Plot & Optimize
  const handlePlotPaste = async () => {
    const joined = pasteRows.map((r) => r.trim()).filter(Boolean).join('\n');
    const parsed = parseCoordinateLines(joined);
    if (parsed.length < 2) {
      const msg = 'Please enter at least 2 coordinates';
      setStatusMsg(msg);
      window.alert(msg);
      return;
    }
    const withSaved = applySavedCompleted(parsed);
    setAllSites([]);
    setStops(withSaved);
    await computeRoute(withSaved, true);
  };

  // Mode B: Bulk Excel / CSV Import
  const handleFileUpload = async (file) => {
    if (!file) return;
    setStatusMsg(`Importing ${file.name}...`);
    try {
      const imported = await parseSpreadsheetFile(file);
      const withSaved = applySavedCompleted(imported);
      setAllSites(withSaved);
      setActiveZoneIdx(0);
      setBulkMode('zones');
      const initialZones = autoSplitIntoZones(withSaved, polesPerNight);
      if (initialZones.length > 0) {
        const firstZoneStops = initialZones[0].sites;
        setStops(firstZoneStops);
        await computeRoute(firstZoneStops, true);
      }
      setStatusMsg(`Imported ${withSaved.length} sites from ${file.name}`);
    } catch (err) {
      setStatusMsg(`Import error: ${err.message}`);
    }
  };

  const handleLoadUrl = async () => {
    if (!csvUrl.trim()) return;
    setStatusMsg('Loading CSV from URL...');
    try {
      const imported = await parseSpreadsheetFromUrl(csvUrl);
      const withSaved = applySavedCompleted(imported);
      setAllSites(withSaved);
      setActiveTab('bulk');
      setActiveZoneIdx(0);
      setBulkMode('zones');
      const initialZones = autoSplitIntoZones(withSaved.filter((s) => !s.completed), polesPerNight);
      if (initialZones.length > 0) {
        setStops(initialZones[0].sites);
        await computeRoute(initialZones[0].sites, true);
      }
      setStatusMsg(`Loaded ${withSaved.length} sites from URL`);
    } catch (err) {
      setStatusMsg(`URL import error: ${err.message}`);
    }
  };

  const handleClearDataset = () => {
    setAllSites([]);
    setStops([]);
    setRouteCoordinates([]);
    setLegs([]);
    setDistanceKm(0);
    setDurationMin(0);
    localStorage.removeItem(DATASET_STORAGE_KEY);
    setStatusMsg('Cleared offline dataset.');
  };

  // Switch active zone in bulk mode
  const handleSelectZone = async (idx) => {
    if (!zones[idx]) return;
    setActiveZoneIdx(idx);
    const zoneStops = zones[idx].sites;
    setStops(zoneStops);
    await computeRoute(zoneStops, true);
  };

  // Toggle site selection in Manual Pick mode
  const handleToggleSelectSite = useCallback(
    (siteId) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(siteId)) next.delete(siteId);
        else next.add(siteId);
        const picked = allSites.filter((s) => next.has(s.id));
        setStops(picked);
        return next;
      });
    },
    [allSites]
  );

  const handleToggleComplete = (stopId) => {
    let nextCompleted = false;
    setStops((prev) =>
      prev.map((s) => {
        if (s.id === stopId) {
          nextCompleted = !s.completed;
          return { ...s, completed: nextCompleted };
        }
        return s;
      })
    );
    setAllSites((prev) =>
      prev.map((s) => (s.id === stopId ? { ...s, completed: nextCompleted } : s))
    );
    try {
      const saved = JSON.parse(localStorage.getItem(COMPLETED_STORAGE_KEY) || '{}');
      saved[stopId] = nextCompleted;
      localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpdateStop = (stopId, patch) => {
    setStops((prev) => prev.map((s) => (s.id === stopId ? { ...s, ...patch } : s)));
  };

  const handleMoveStop = async (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= stops.length) return;
    const next = [...stops];
    [next[index], next[targetIdx]] = [next[targetIdx], next[index]];
    setStops(next);
    await computeRoute(next, false);
  };

  const handleReverseOrder = async () => {
    if (stops.length < 2) return;
    const reversed = [...stops].reverse();
    setStops(reversed);
    await computeRoute(reversed, false);
  };

  const handlePullNearestPoles = async (count) => {
    if (!stops.length || !filteredSites.length) return;
    const lastStop = stops[stops.length - 1];
    const activeIds = new Set(stops.map((s) => s.id));
    const candidates = filteredSites
      .filter((s) => !s.completed && !activeIds.has(s.id))
      .map((s) => ({ site: s, dist: corridorDistanceKm(lastStop, s) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, count)
      .map((item) => item.site);

    if (!candidates.length) {
      setStatusMsg('No more uncompleted poles available to pull.');
      return;
    }

    const nextStops = [...stops, ...candidates];
    setStops(nextStops);
    await computeRoute(nextStops, false);
  };

  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}master-poles.csv`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((csvText) => {
        if (!csvText) return;
        const lines = csvText.split(/\r?\n/).slice(1).filter(Boolean);
        const parsed = lines
          .map((line, idx) => {
            const cols = line.match(/(".*?"|[^,]+)(?=\s*,|\s*$)/g) || [];
            const clean = (v) => String(v || '').replace(/^"|"$/g, '').trim();
            const lat = parseFloat(clean(cols[1]));
            const lng = parseFloat(clean(cols[2]));
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            return {
              id: `master-${idx}`,
              siteId: clean(cols[0]) || `POLE-${idx + 1}`,
              lat,
              lng,
              roadName: clean(cols[3]),
              description: clean(cols[4]),
              completed: false,
            };
          })
          .filter(Boolean);
        if (parsed.length > 0) setMasterSites(parsed);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('https://api.counterapi.dev/v1/skyroute-kl/visits/up')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.count === 'number') setVisitorCount(d.count);
      })
      .catch(() => {});

    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && d.ip) {
          setIpInfo({ ip: d.ip, country: d.country, code: d.country_code });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => setDeferredPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
      return;
    }
    window.alert(
      'To install SkyRoute KL:\n• Android Chrome: Tap ⋮ menu → "Install app" or "Add to Home screen"\n• iPhone Safari: Tap Share (↑) → "Add to Home Screen"'
    );
  };

  const handleDownloadSampleCsv = () => {
    const csv = [
      'Site ID,Latitude,Longitude,Road Name,Status',
      'WEBE,3.147100,101.705600,Jalan Sultan Ismail,18 meter',
      'CELCOM,3.149200,101.708100,Jalan Raja Chulan,18 meter',
      'WEBE,3.151800,101.711400,Jalan Ampang,18 meter',
      'CELCOM,3.144500,101.703200,Jalan Bukit Bintang,18 meter',
      'WEBE,3.142100,101.699800,Jalan Pudu,18 meter',
      'CELCOM,3.157900,101.712300,Jalan Tun Razak,18 meter',
      'WEBE,3.160400,101.715100,Jalan Yap Kwan Seng,18 meter',
      'CELCOM,3.163200,101.718500,Jalan Semarak,18 meter',
      'WEBE,3.155100,101.721200,Jalan Jelatek,18 meter',
      'CELCOM,3.152600,101.724800,Jalan Ampang Hilir,18 meter',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'skyroute-sample-poles.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddNearestFromStop = async (anchorStop, count = 4) => {
    if (!filteredSites.length) return;
    const activeIds = new Set(stops.map((s) => s.id));
    const nearest = filteredSites
      .filter((s) => !s.completed && !activeIds.has(s.id) && s.id !== anchorStop.id)
      .map((s) => ({ site: s, dist: corridorDistanceKm(anchorStop, s) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, count)
      .map((item) => item.site);

    if (!nearest.length) {
      setStatusMsg('No more uncompleted poles nearby.');
      return;
    }

    const nextStops = [...stops, ...nearest];
    const nextSelected = new Set(selectedIds);
    nearest.forEach((s) => nextSelected.add(s.id));
    setSelectedIds(nextSelected);
    setStops(nextStops);
    await computeRoute(nextStops, true);
  };

  const handleManualFillGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg('Geolocation unavailable on this device.');
      return;
    }
    setStatusMsg('Getting GPS location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setManualInput(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
        setStatusMsg('GPS coordinates filled.');
      },
      () => setStatusMsg('Unable to get GPS location.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const parseManualCoords = () => {
    const [latStr, lngStr] = manualInput.split(',').map((v) => v.trim());
    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setStatusMsg('Enter valid Lat, Long (e.g. 3.1471, 101.7056)');
      return null;
    }
    return { lat, lng };
  };

  const handleManualAddPoint = async () => {
    const coords = parseManualCoords();
    if (!coords) return;
    const customStop = {
      id: `custom-${Date.now()}`,
      siteId: `Point (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      lat: coords.lat,
      lng: coords.lng,
      roadName: 'Custom Coordinate',
      completed: false,
      isPointX: stops.length === 0,
    };
    const nextStops = [...stops, customStop];
    setStops(nextStops);
    if (nextStops.length >= 2) {
      await computeRoute(nextStops, false);
    } else {
      setStatusMsg('Added custom point to Manual Pick.');
    }
  };

  const handleManualSearchNearby = async () => {
    setManualError('');
    let anchor = null;
    if (!manualInput.trim()) {
      if (stops.length > 0) {
        anchor = stops[stops.length - 1];
      } else {
        const msg = 'Enter a valid Lat, Long or tap GPS first';
        setManualError(msg);
        setStatusMsg(msg);
        return;
      }
    } else {
      const coords = parseManualCoords();
      if (!coords) {
        const msg = 'Enter a valid Lat, Long or tap GPS first';
        setManualError(msg);
        return;
      }
      anchor = {
        id: `custom-${Date.now()}`,
        siteId: 'Point X',
        lat: coords.lat,
        lng: coords.lng,
        roadName: 'Custom Coordinate',
        completed: false,
        isPointX: true,
      };
    }

    let availableSites = filteredSites.length ? filteredSites : allSites;
    if (!availableSites.length) {
      try {
        const saved = localStorage.getItem(DATASET_STORAGE_KEY);
        if (saved) availableSites = JSON.parse(saved);
      } catch {
        // ignore storage errors
      }
    }
    if ((!availableSites || !availableSites.length) && masterSites.length) {
      availableSites = masterSites;
    }
    if (!availableSites || !availableSites.length) {
      setManualError('Please upload a CSV/Excel file first.');
      return;
    }

    const toRad = (deg) => (deg * Math.PI) / 180;
    const haversineKm = (a, b) => {
      const R = 6371;
      const dLat = toRad(b.lat - a.lat);
      const dLng = toRad(b.lng - a.lng);
      const s1 = Math.sin(dLat / 2);
      const s2 = Math.sin(dLng / 2);
      const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
      return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    };

    const activeIds = new Set(stops.map((s) => s.id));
    const nearest = availableSites
      .filter((s) => !s.completed && !activeIds.has(s.id) && s.id !== anchor.id)
      .map((s) => ({ site: s, dist: haversineKm(anchor, s) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, manualNearbyCount)
      .map((item) => item.site);

    if (!nearest.length) {
      setManualError('No uncompleted poles available near that coordinate.');
      setStatusMsg('No uncompleted poles available near that coordinate.');
      return;
    }

    const nextStops =
      stops.length === 0
        ? [anchor, ...nearest]
        : manualInput.trim()
        ? [...stops, anchor, ...nearest]
        : [...stops, ...nearest];
    const nextSelected = new Set(selectedIds);
    nearest.forEach((s) => nextSelected.add(s.id));
    setSelectedIds(nextSelected);
    setStops(nextStops);
    await computeRoute(nextStops, true);
  };

  const handleOcrImage = async (file) => {
    if (!file) return;
    setOcrLoading(true);
    setOcrStatus('Scanning image for coordinates...');
    try {
      const {
        data: { text },
      } = await Tesseract.recognize(file, 'eng');
      const regex =
        /(1\.[0-9]{2,}|[2-6]\.[0-9]{2,}|7\.[0-4][0-9]*)\s*[,;\s\t\r\n/|]+\s*((?:99\.[5-9]|1[01][0-9]\.[0-9]+|120\.0+)[0-9]*)/g;
      const extracted = [];
      let match;
      while ((match = regex.exec(text)) !== null) {
        const lat = parseFloat(match[1]);
        const lng = parseFloat(match[2]);
        if (lat >= 1.0 && lat <= 7.5 && lng >= 99.5 && lng <= 120.0) {
          extracted.push(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
        }
      }
      if (!extracted.length) {
        setOcrStatus('No Malaysia/KL coordinates found in image.');
        return;
      }
      const existing = pasteRows.map((r) => r.trim()).filter(Boolean);
      const merged = [...existing, ...extracted];
      const padded = merged.length >= 5 ? merged : [...merged, ...Array(5 - merged.length).fill('')];
      setPasteRows(padded);
      setOcrStatus(`Extracted ${extracted.length} coordinates from image`);
      const parsed = parseCoordinateLines(merged.join('\n'));
      if (parsed.length > 0) {
        setStops(parsed);
        await computeRoute(parsed, true);
      }
    } catch (err) {
      setOcrStatus(`OCR failed: ${err.message}`);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleRowPaste = (e, startIdx) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!text.includes('\n')) return;
    e.preventDefault();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const formatted = lines.map((line) => {
      const parsed = parseCoordinateLines(line);
      return parsed.length ? `${parsed[0].lat}, ${parsed[0].lng}` : line;
    });
    const next = [...pasteRows];
    while (next.length < startIdx + formatted.length) {
      next.push('');
    }
    formatted.forEach((val, offset) => {
      next[startIdx + offset] = val;
    });
    setPasteRows(next);
  };

  const handlePasteBox = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) handleOcrImage(file);
        return;
      }
    }
  };

  const handleLocateGps = useCallback(() => {
    if (!navigator.geolocation) {
      setStatusMsg('Geolocation unavailable on this device.');
      return;
    }
    setStatusMsg('Locating your GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'You Are Here (GPS)',
        };
        const formatted = `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`;
        setGpsLocation(coords);
        setPointXInput(formatted);
        setPasteRows((prev) => {
          const next = [...prev];
          next[0] = formatted;
          return next;
        });
        setStatusMsg('GPS saved to Stop 1');
      },
      () => setStatusMsg('Unable to get GPS location.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  const handleStartFromPointX = useCallback(
    async (anchor, count = pointXCount) => {
      let availableSites = filteredSites.length ? filteredSites : allSites;
      if (!availableSites.length) {
        try {
          const saved = localStorage.getItem(DATASET_STORAGE_KEY);
          if (saved) availableSites = JSON.parse(saved);
        } catch {
          // ignore storage errors
        }
      }
      if ((!availableSites || !availableSites.length) && masterSites.length) {
        availableSites = masterSites;
      }

      if (!availableSites || !availableSites.length) {
        const msg = 'Please upload your CSV/Excel file first before scanning nearby sites.';
        setStatusMsg(msg);
        window.alert(msg);
        return;
      }

      const toRad = (deg) => (deg * Math.PI) / 180;
      const haversineKm = (a, b) => {
        const R = 6371;
        const dLat = toRad(b.lat - a.lat);
        const dLng = toRad(b.lng - a.lng);
        const sinLat = Math.sin(dLat / 2);
        const sinLng = Math.sin(dLng / 2);
        const h =
          sinLat * sinLat +
          Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
        return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
      };

      const pointXStop = anchor.id
        ? { ...anchor, isPointX: true }
        : {
            id: 'point-x',
            siteId: anchor.label || `Point X (${anchor.lat.toFixed(4)}, ${anchor.lng.toFixed(4)})`,
            lat: anchor.lat,
            lng: anchor.lng,
            roadName: 'Starting Anchor (Point X)',
            completed: false,
            isPointX: true,
          };

      const nearest = availableSites
        .filter((s) => !s.completed && s.id !== pointXStop.id)
        .map((s) => ({ site: s, dist: haversineKm(pointXStop, s) }))
        .sort((a, b) => a.dist - b.dist)
        .slice(0, count)
        .map((item) => item.site);

      if (!nearest.length) {
        setStatusMsg('No uncompleted poles available near Point X.');
        return;
      }

      const dynamicStops = [pointXStop, ...nearest];
      setActiveTab('bulk');
      setBulkMode('zones');
      setStops(dynamicStops);
      await computeRoute(dynamicStops, true);
    },
    [filteredSites, allSites, masterSites, computeRoute, pointXCount]
  );

  const handleFillGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg('Geolocation unavailable on this device.');
      return;
    }
    setStatusMsg('Getting GPS location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPointXInput(`${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
        setStatusMsg('GPS coordinates filled.');
      },
      () => {
        setStatusMsg('Unable to get GPS location.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSearchPointX = () => {
    setPointXError('');
    const [latStr, lngStr] = pointXInput.split(',').map((v) => v.trim());
    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const msg = 'Enter a valid Lat, Long or tap My GPS first';
      setPointXError(msg);
      setStatusMsg(msg);
      return;
    }
    handleStartFromPointX({ lat, lng, label: 'Point X' }, pointXCount);
  };

  const handleStartFromGps = () => {
    if (!navigator.geolocation) {
      const raw = window.prompt('Geolocation unavailable. Enter Point X (lat, lng):');
      if (!raw) return;
      const [latStr, lngStr] = raw.split(',').map((v) => v.trim());
      const lat = parseFloat(latStr);
      const lng = parseFloat(lngStr);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        setStatusMsg('Invalid coordinates. Use format: 3.1390, 101.6869');
        return;
      }
      handleStartFromPointX({ lat, lng, label: 'Point X' });
      return;
    }

    setStatusMsg('Getting GPS location for Point X...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleStartFromPointX({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'My GPS (Point X)',
        });
      },
      () => {
        const raw = window.prompt('GPS blocked/unavailable. Paste Point X (lat, lng):');
        if (!raw) return;
        const [latStr, lngStr] = raw.split(',').map((v) => v.trim());
        const lat = parseFloat(latStr);
        const lng = parseFloat(lngStr);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          setStatusMsg('Invalid coordinates. Use format: 3.1390, 101.6869');
          return;
        }
        handleStartFromPointX({ lat, lng, label: 'Point X' });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const batchTitle =
    activeTab === 'bulk' && bulkMode === 'zones' && zones[activeZoneIdx]
      ? zones[activeZoneIdx].zoneName
      : activeTab === 'bulk' && bulkMode === 'manual'
      ? `Manual Pick (${stops.length} Stops)`
      : 'Quick Paste Route';

  return (
    <div
      className={`min-h-screen flex flex-col ${
        darkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      } print:bg-white print:text-black`}
    >
      {/* Top Header */}
      <header
        className={`no-print sticky top-0 z-30 border-b px-4 py-3 backdrop-blur ${
          darkMode
            ? 'border-slate-800 bg-slate-950/90'
            : 'border-slate-200 bg-white/90'
        }`}
      >
        <div className="flex w-full max-w-none flex-wrap items-center justify-between gap-3 px-3 lg:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-slate-950 text-xs font-black tracking-tight shadow">
              SKY
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold tracking-tight">
                Sky Walker Route Planner
              </h1>
              <p className="text-[11px] text-slate-400">
                Night Shift Maintenance &amp; OSRM Road Routing
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                darkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title="Toggle Dark / Light Mode"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{darkMode ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportStopsToExcel(stops, batchTitle, {
                  distanceKm,
                  durationMin,
                  spanKm,
                  freeLimitKm,
                  excessKm,
                  extraRateRm,
                  extraChargeRm,
                  legs,
                })
              }
              disabled={!stops.length}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                darkMode
                  ? 'border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Export Excel
            </button>

            <button
              type="button"
              onClick={handleClearDataset}
              disabled={!stops.length && !allSites.length}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                darkMode
                  ? 'border-slate-700 bg-slate-900 text-rose-300 hover:bg-slate-800'
                  : 'border-slate-300 bg-white text-rose-600 hover:bg-slate-100'
              }`}
              title="Reset / Clear Route"
            >
              Reset / Clear
            </button>

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new Event('skyroute:prepare-print'));
              }}
              disabled={!stops.length}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow hover:bg-amber-400 cursor-pointer disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Export PDF (A4)
            </button>
          </div>
        </div>
      </header>

      {/* Main Split-Pane Layout */}
      <main className="w-full max-w-none flex-1 flex flex-col md:grid md:grid-cols-[380px_1fr] lg:grid-cols-[460px_1fr] xl:grid-cols-[500px_1fr] print-container">
        {/* Left Sidebar (Hidden on Print) */}
        <aside
          className={`no-print relative z-10 order-2 md:order-1 flex flex-col w-full flex-1 min-h-0 overflow-y-auto border-t md:border-t-0 md:border-r px-4 pt-3 pb-8 gap-4 md:h-[calc(100vh-61px)] md:overflow-y-auto ${
            darkMode ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-50'
          }`}
        >
          {/* Mode Tabs */}
          <div
            className={`grid grid-cols-2 rounded-xl p-1 ${
              darkMode ? 'bg-slate-900' : 'bg-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition ${
                activeTab === 'paste'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : darkMode
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-700 hover:text-black'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Quick Paste
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bulk')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold cursor-pointer transition ${
                activeTab === 'bulk'
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : darkMode
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-700 hover:text-black'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Bulk Excel / CSV
            </button>
          </div>

          {/* Mode A: Quick Paste */}
          {activeTab === 'paste' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-400">
                  Paste 1–20 lines of Lat, Long (Ctrl+V supported)
                </label>
                <label className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer">
                  <span>{ocrLoading ? 'Scanning...' : '📷 Upload / Paste Screenshot (OCR)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={ocrLoading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleOcrImage(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              {ocrStatus && (
                <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300">
                  {ocrStatus}
                </div>
              )}
              {(allSites.length > 0 || masterSites.length > 0) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]">
                  <span className="font-semibold text-emerald-300">
                    Master DB Ready: {allSites.length > 0 ? filteredSites.length : masterSites.length} Poles
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="rounded bg-emerald-500 px-2 py-0.5 font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer">
                      Upload
                      <input
                        type="file"
                        accept=".csv,.xlsx,.xls"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileUpload(file);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleDownloadSampleCsv}
                      className="rounded border border-emerald-500/40 bg-slate-900/70 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-slate-800 cursor-pointer"
                    >
                      Sample
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-1.5" onPaste={handlePasteBox}>
                {pasteRows.map((rowVal, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <span className="w-12 shrink-0 text-[11px] font-semibold text-slate-400">
                      Stop {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={rowVal}
                      onChange={(e) => {
                        const next = [...pasteRows];
                        next[idx] = e.target.value;
                        setPasteRows(next);
                      }}
                      onPaste={(e) => handleRowPaste(e, idx)}
                      placeholder="Lat, Long (e.g. 3.1471, 101.7056)"
                      className={`flex-1 min-w-0 rounded-lg border px-2.5 py-1.5 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 ${
                        darkMode
                          ? 'border-slate-800 bg-slate-900 text-slate-100 placeholder:text-slate-500'
                          : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (pasteRows.length > 5) {
                          setPasteRows(pasteRows.filter((_, i) => i !== idx));
                        } else {
                          const next = [...pasteRows];
                          next[idx] = '';
                          setPasteRows(next);
                        }
                      }}
                      className="shrink-0 rounded-lg border border-slate-700 bg-slate-900/70 px-2 py-1.5 text-xs font-bold text-slate-400 hover:text-rose-400 cursor-pointer"
                      title={pasteRows.length > 5 ? 'Remove row' : 'Clear row'}
                    >
                      &times;
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPasteRows([...pasteRows, ''])}
                    className="flex-1 rounded-lg border border-dashed border-slate-700 py-1.5 text-xs font-semibold text-slate-300 hover:border-amber-500 hover:text-amber-300 cursor-pointer"
                  >
                    + Add Coordinate
                  </button>
                  <div className="flex flex-1 items-center gap-1.5 min-w-0">
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={nearbyCount}
                      onChange={(e) => setNearbyCount(e.target.value)}
                      className="w-14 shrink-0 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-center text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-400"
                      title="Number of nearby sites to fetch"
                    />
                    <button
                      type="button"
                      onClick={handleFill4Nearby}
                      disabled={loadingRoute}
                      className="flex-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer disabled:opacity-40"
                    >
                      Find Nearby Sites
                    </button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handlePlotPaste}
                disabled={loadingRoute}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 shadow hover:bg-amber-400 cursor-pointer disabled:opacity-50"
              >
                <Route className="h-4 w-4" />
                {loadingRoute ? 'Routing...' : 'Generate Route'}
              </button>
            </div>
          )}

          {/* Mode B: Bulk Excel / CSV */}
          {activeTab === 'bulk' && (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFileUpload(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center cursor-pointer transition ${
                  isDragging
                    ? 'border-amber-400 bg-amber-500/10'
                    : darkMode
                    ? 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
                    : 'border-slate-300 bg-white hover:border-slate-400'
                }`}
              >
                <Upload className="h-6 w-6 text-amber-400 mb-1.5" />
                <p className="text-xs font-bold">
                  Upload CSV / Excel (Phone / Google Drive)
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Tap to browse or drag &amp; drop (.xlsx, .xls, .csv)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.xls,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </div>

              {/* Google Sheets / CSV URL Import */}
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={csvUrl}
                  onChange={(e) => setCsvUrl(e.target.value)}
                  placeholder="Import from Google Sheets / CSV URL..."
                  className={`flex-1 rounded-lg border px-2.5 py-2 text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 ${
                    darkMode
                      ? 'border-slate-800 bg-slate-900 text-slate-100 placeholder:text-slate-500'
                      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleLoadUrl}
                  className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer"
                >
                  Load URL
                </button>
              </div>

              {/* Scan Nearby from Point X */}
              {allSites.length > 0 && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-2.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-sky-300">
                      Scan Nearby from Point X
                    </span>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-900/70 p-0.5 text-[10px] font-semibold">
                      {[3, 5, 7, 10].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() => setPointXCount(cnt)}
                          className={`px-2 py-0.5 rounded-md cursor-pointer ${
                            pointXCount === cnt
                              ? 'bg-sky-500 text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {cnt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={pointXInput}
                      onChange={(e) => setPointXInput(e.target.value)}
                      placeholder="Enter Point X Lat, Long (e.g. 3.1471, 101.7056)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={handleFillGps}
                      className="shrink-0 rounded-lg border border-slate-700 bg-slate-900/80 px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                      📍 My GPS
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleSearchPointX}
                    disabled={loadingRoute}
                    className="w-full rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer disabled:opacity-40"
                  >
                    Search &amp; Generate Route
                  </button>
                  {pointXError && (
                    <p className="text-[11px] font-semibold text-rose-400">{pointXError}</p>
                  )}
                </div>
              )}

              {/* Offline Saved Dataset Status Bar */}
              {allSites.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px]">
                  <span className="font-semibold text-emerald-300">
                    Saved Offline: {filteredSites.length} Poles ({zones.length} Zones)
                  </span>
                  <button
                    type="button"
                    onClick={handleClearDataset}
                    className="rounded bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-rose-600 cursor-pointer"
                  >
                    Replace / Clear Data
                  </button>
                </div>
              )}

              {allSites.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/50 p-2.5">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={bulkSearchQuery}
                      onChange={(e) => setBulkSearchQuery(e.target.value)}
                      placeholder="Search area, road, postcode or Site ID (e.g. Segambut, 51200)..."
                      className={`w-full rounded-lg border pl-2.5 pr-7 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 ${
                        darkMode
                          ? 'border-slate-700 bg-slate-900 text-slate-100 placeholder:text-slate-500'
                          : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
                      }`}
                    />
                    {bulkSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setBulkSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2 text-slate-400 hover:text-slate-200 text-sm font-bold leading-none cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                  {bulkSearchQuery.trim() && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-300">
                        Found {bulkSearchFilteredSites.length} {bulkSearchFilteredSites.length === 1 ? 'pole' : 'poles'} for &apos;{bulkSearchQuery.trim()}&apos;
                      </span>
                      <button
                        type="button"
                        disabled={bulkSearchFilteredSites.length === 0 || loadingRoute}
                        onClick={() => {
                          setStops(bulkSearchFilteredSites);
                          computeRoute(bulkSearchFilteredSites, true);
                        }}
                        className="shrink-0 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer disabled:opacity-40"
                      >
                        Route Filtered
                      </button>
                    </div>
                  )}
                </div>
              )}

              {allSites.length > 0 && (
                <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'all', label: 'All Zones' },
                      { id: 'zones', label: 'Single Zone' },
                      { id: 'manual', label: 'Manual Pick' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setBulkMode(m.id);
                          if (m.id === 'zones' && zones[activeZoneIdx]) {
                            setStops(zones[activeZoneIdx].sites);
                            computeRoute(zones[activeZoneIdx].sites, true);
                          } else if (m.id === 'manual') {
                            const picked = filteredSites.filter((s) => selectedIds.has(s.id));
                            setStops(picked);
                          } else if (m.id === 'all') {
                            setStops([]);
                          }
                        }}
                        className={`rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                          bulkMode === m.id
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Exclude 'Belum Dibina' filter & Completed Counter */}
                  <div className="space-y-1 pt-1">
                    <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                      <span className="text-slate-300">
                        Exclude &apos;Belum Dibina&apos; poles ({filteredSites.length}/{allSites.length})
                      </span>
                      <input
                        type="checkbox"
                        checked={excludeBelumDibina}
                        onChange={(e) => {
                          setExcludeBelumDibina(e.target.checked);
                          setActiveZoneIdx(0);
                        }}
                        className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
                      />
                    </label>
                    <div className="text-[11px] font-medium text-emerald-400">
                      Completed: {completedCount} / {filteredSites.length} Poles
                    </div>
                  </div>

                  {/* Zone Size Selector: 5, 10, or custom */}
                  {(bulkMode === 'zones' || bulkMode === 'all') && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-1.5 text-xs">
                        <span className="text-slate-400">Poles/Night:</span>
                        <div className="flex items-center gap-1">
                          {[5, 10].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => {
                                setPolesPerNight(n);
                                setActiveZoneIdx(0);
                              }}
                              className={`rounded px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                polesPerNight === n
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {n} Poles
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={25}
                            value={polesPerNight}
                            onChange={(e) => {
                              setPolesPerNight(Number(e.target.value) || 5);
                              setActiveZoneIdx(0);
                            }}
                            className="w-12 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center text-xs"
                          />
                        </div>
                      </div>

                      {bulkMode === 'zones' && zones.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectZone(Math.max(0, activeZoneIdx - 1))}
                            disabled={activeZoneIdx === 0}
                            className="rounded-lg bg-slate-800 p-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <select
                            value={activeZoneIdx}
                            onChange={(e) => handleSelectZone(Number(e.target.value))}
                            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium"
                          >
                            {zones.map((z, idx) => (
                              <option key={z.zoneNumber} value={idx}>
                                {z.zoneName} ({z.sites.length} poles)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectZone(Math.min(zones.length - 1, activeZoneIdx + 1))
                            }
                            disabled={activeZoneIdx >= zones.length - 1}
                            className="rounded-lg bg-slate-800 p-1.5 text-slate-200 disabled:opacity-40 cursor-pointer"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {bulkMode === 'manual' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-sky-300">
                        <span>Click pins on map to pick ({stops.length} selected)</span>
                        {stops.length >= 2 && (
                          <button
                            type="button"
                            onClick={() => computeRoute(stops, false)}
                            className="rounded bg-sky-500 px-2 py-1 font-semibold text-slate-950 cursor-pointer"
                          >
                            Route Picked
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={manualInput}
                          onChange={(e) => setManualInput(e.target.value)}
                          placeholder="Enter Lat, Long (e.g. 3.1471, 101.7056)"
                          className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                        />
                        <button
                          type="button"
                          onClick={handleManualFillGps}
                          className="shrink-0 rounded-lg border border-slate-700 bg-slate-900/80 px-2 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                        >
                          📍 GPS
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleManualAddPoint}
                          disabled={loadingRoute}
                          className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer disabled:opacity-40"
                        >
                          + Add Point
                        </button>
                        <div className="flex items-center gap-0.5 rounded-lg bg-slate-900/80 p-0.5 text-[10px] font-semibold">
                          {[5, 10].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => setManualNearbyCount(cnt)}
                              className={`px-1.5 py-1 rounded-md cursor-pointer ${
                                manualNearbyCount === cnt
                                  ? 'bg-sky-500 text-slate-950'
                                  : 'text-slate-300 hover:text-white'
                              }`}
                            >
                              {cnt}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleManualSearchNearby}
                          disabled={loadingRoute}
                          className="flex-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-sky-400 cursor-pointer disabled:opacity-40"
                        >
                          Search &amp; Add Nearby ({manualNearbyCount})
                        </button>
                      </div>
                      {manualError && (
                        <p className="text-[11px] font-semibold text-rose-400">{manualError}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Route Summary & Optimize TSP */}
          {stops.length > 0 && (
            <div
              className={`rounded-xl border p-3 space-y-2 ${
                darkMode ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {stops.length} Stops &bull; {distanceKm} km &bull; ~{durationMin} min
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleReverseOrder}
                    disabled={loadingRoute || stops.length < 2}
                    title="Reverse stop order"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                      darkMode
                        ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200'
                    }`}
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    Reverse
                  </button>
                  <button
                    type="button"
                    onClick={() => computeRoute(stops, true)}
                    disabled={loadingRoute || stops.length < 2}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-sky-400 cursor-pointer disabled:opacity-40"
                  >
                    <Sparkles className="h-3 w-3" />
                    Optimize (TSP)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStops([]);
                      setRouteCoordinates([]);
                      setDistanceKm(0);
                      setDurationMin(0);
                      setLegs([]);
                      setSelectedIds(new Set());
                      setPasteRows(['', '', '', '', '']);
                      setStatusMsg('Route cleared. Master DB kept.');
                    }}
                    className="inline-flex items-center rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    title="Clear route & pins (keeps Master DB)"
                  >
                    Clear
                  </button>
                </div>
              </div>
              {statusMsg && (
                <p className="text-[11px] text-slate-400 truncate">{statusMsg}</p>
              )}

              {/* Point X & Pull Next Nearest Poles */}
              {allSites.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={handleStartFromGps}
                    disabled={loadingRoute}
                    className="w-full rounded-lg bg-sky-500/20 border border-sky-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/30 cursor-pointer disabled:opacity-40"
                  >
                    Start From My GPS (Point X)
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-emerald-300 shrink-0">
                      + Scan Nearby from Last Stop:
                    </span>
                    {[2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => handlePullNearestPoles(cnt)}
                        disabled={loadingRoute}
                        className="flex-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-2 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer disabled:opacity-40"
                      >
                        +{cnt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Skylift Distance Limit Badge */}
              <div
                className={`rounded-lg px-2.5 py-2 text-xs font-semibold ${
                  excessKm > 0
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                }`}
              >
                {excessKm > 0
                  ? `Exceeds ${freeLimitKm.toFixed(1)} km by ${excessKm.toFixed(2)} km`
                  : `Within ${freeLimitKm.toFixed(1)} km Free Limit`}
              </div>

              {/* Adjustable Free Limit */}
              <div className="text-[11px]">
                <label className="flex items-center justify-between gap-1 text-slate-400">
                  <span>Free Limit (km):</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={freeLimitKm}
                    onChange={(e) => setFreeLimitKm(Math.max(0, Number(e.target.value) || 0))}
                    className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center text-slate-100"
                  />
                </label>
              </div>

              {/* Leg-by-Leg Segment Breakdown */}
              {legs.length > 0 && (
                <div className="pt-1.5 border-t border-slate-800 space-y-1 text-[11px]">
                  <div className="font-semibold text-slate-300">Route Distance Summary</div>
                  {legs.map((leg) => (
                    <div
                      key={`${leg.from}-${leg.to}`}
                      className="flex items-center justify-between text-slate-400"
                    >
                      <span>
                        Route {leg.from} &rarr; {leg.to}:
                      </span>
                      <span className="font-mono text-slate-200">
                        {leg.distanceKm.toFixed(2)} km (~{leg.durationMin} min)
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800/70 text-slate-400">
                    <span>Point A &rarr; Point B Span:</span>
                    <span className="font-mono text-sky-400">{spanKm.toFixed(2)} km</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Empty State Cards (Before Dataset Upload) */}
          {allSites.length === 0 && stops.length === 0 && (
            <div className="space-y-3">
              <div
                className={`rounded-xl border p-3 ${
                  darkMode
                    ? 'border-slate-800 bg-slate-900/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <h3 className="text-xs font-bold text-amber-400 mb-2">
                  Operations &amp; Skylift Parameters
                </h3>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-lg bg-slate-950/50 p-2 border border-slate-800/70">
                    <div className="text-slate-400 text-[10px]">Free Radius Limit</div>
                    <div className="font-bold text-emerald-400">9.5 km</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/50 p-2 border border-slate-800/70">
                    <div className="text-slate-400 text-[10px]">Extra Mileage</div>
                    <div className="font-bold text-amber-300">Per km (&gt; 9.5 km)</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/50 p-2 border border-slate-800/70">
                    <div className="text-slate-400 text-[10px]">Default Shift</div>
                    <div className="font-bold text-sky-300">5 / 10 Poles</div>
                  </div>
                </div>
              </div>

              <div
                className={`rounded-xl border p-3 space-y-2.5 ${
                  darkMode
                    ? 'border-slate-800 bg-slate-900/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <h3 className="text-xs font-bold text-sky-300">
                  3-Step Field Workflow
                </h3>
                <ol className="space-y-1.5 text-[11px] text-slate-300">
                  <li>
                    <span className="font-bold text-amber-400">1.</span> Upload CSV / Scan Point X
                  </li>
                  <li>
                    <span className="font-bold text-amber-400">2.</span> Auto-Optimize One-Way Route
                  </li>
                  <li>
                    <span className="font-bold text-amber-400">3.</span> Field Navigate &amp; Print A4 Sheet
                  </li>
                </ol>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    Download Sample CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleInstallPwa}
                    className="flex-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    📲 Install Mobile App
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Stop List */}
          <div className="space-y-2.5 pb-6">
            {stops.map((stop, idx) => (
              <StopCard
                key={stop.id}
                stop={stop}
                index={idx}
                isFirst={idx === 0}
                isLast={idx === stops.length - 1}
                onMoveUp={() => handleMoveStop(idx, -1)}
                onMoveDown={() => handleMoveStop(idx, 1)}
                onToggleComplete={handleToggleComplete}
                onUpdateStop={handleUpdateStop}
                onAddNearest4={
                  activeTab === 'bulk' && bulkMode === 'manual'
                    ? () => handleAddNearestFromStop(stop, 4)
                    : null
                }
                darkMode={darkMode}
              />
            ))}
          </div>

          <footer className="mt-auto pt-3 border-t border-slate-800/70 text-center text-[10px] text-slate-500 space-y-1.5">
            <div>Sky Walker Consortium &bull; Field Logistics Engine</div>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
              <span>Total Visitors: {visitorCount !== null ? visitorCount.toLocaleString() : 'Offline'}</span>
              <span>
                {ipInfo ? `IP: ${ipInfo.ip} • ${ipInfo.country} (${ipInfo.code})` : 'IP: Unavailable'}
              </span>
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  setFeedbackSent(false);
                  setFeedbackOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900/70 px-2 py-0.5 text-[10px] font-semibold text-sky-300 hover:bg-slate-800 cursor-pointer"
              >
                💬 Feedback &amp; Suggestion
              </button>
            </div>
          </footer>

          {feedbackOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-amber-400">Feedback &amp; Suggestion</h3>
                  <button
                    type="button"
                    onClick={() => setFeedbackOpen(false)}
                    className="text-slate-400 hover:text-white text-sm font-bold cursor-pointer"
                  >
                    &times;
                  </button>
                </div>
                <input
                  type="text"
                  value={feedbackName}
                  onChange={(e) => setFeedbackName(e.target.value)}
                  placeholder="Your Name (optional)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <textarea
                  rows={3}
                  value={feedbackMsg}
                  onChange={(e) => setFeedbackMsg(e.target.value)}
                  placeholder="Write your feedback or suggestion..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                {feedbackSent && (
                  <p className="text-[11px] text-emerald-400 font-semibold">
                    Email client opened — thank you for your feedback!
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setFeedbackOpen(false)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const body = encodeURIComponent(
                        `Name: ${feedbackName || 'Anonymous'}\n\n${feedbackMsg}`
                      );
                      window.location.href = `mailto:support@smartassist.asia?subject=SkyRoute%20KL%20Feedback&body=${body}`;
                      setFeedbackSent(true);
                    }}
                    disabled={!feedbackMsg.trim()}
                    className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer disabled:opacity-40"
                  >
                    Send
                  </button>
                </div>
              </div>
            </div>
          )}
        </aside>

        {/* Right Canvas: Interactive Leaflet Map */}
        <section
          className="no-print relative order-1 md:order-2 w-full h-[45vh] min-h-[260px] shrink-0 overflow-hidden md:h-[calc(100vh-61px)]"
        >
          <MapCanvas
            stops={stops}
            allSites={filteredSites}
            zones={zones}
            activeZoneColor={
              activeTab === 'bulk' && bulkMode === 'zones' && zones[activeZoneIdx]
                ? getZoneColor(zones[activeZoneIdx].zoneNumber)
                : '#f59e0b'
            }
            bulkMode={activeTab === 'bulk' ? bulkMode : 'none'}
            selectedIds={selectedIds}
            onToggleSelectSite={handleToggleSelectSite}
            onStartFromHere={(loc) => {
              const coordText = `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`;
              setPointXInput(coordText);
              setQuickRows((prev) => {
                const next = [...prev];
                next[0] = {
                  ...(next[0] || {}),
                  id: next[0]?.id || 'row-0',
                  label: loc.label || coordText,
                  coords: coordText,
                };
                return next;
              });
              handleStartFromPointX(loc);
            }}
            onAddStop={(loc) => {
              const newStop = {
                id: `map-${Date.now()}`,
                lat: loc.lat,
                lng: loc.lng,
                label: loc.label || `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`,
                roadName: loc.roadName || loc.label || '',
              };
              const nextStops = [...stops, newStop];
              setStops(nextStops);
              computeRoute(nextStops, false);
            }}
            gpsLocation={gpsLocation}
            onLocateGps={handleLocateGps}
            routeCoordinates={routeCoordinates}
            darkMode={darkMode}
          />
        </section>

        {/* A4 Print-Only Work Order Table */}
        <PrintJobSheet
          stops={stops}
          routeCoordinates={routeCoordinates}
          batchTitle={batchTitle}
          distanceKm={distanceKm}
          durationMin={durationMin}
          legs={legs}
          spanKm={spanKm}
          freeLimitKm={freeLimitKm}
          extraRateRm={extraRateRm}
          excessKm={excessKm}
          extraChargeRm={extraChargeRm}
        />
      </main>
    </div>
  );
}

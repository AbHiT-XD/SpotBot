import { useEffect, useMemo, useState } from 'react';

import { API_BASE_URL } from '../../shared/api/baseUrl';
// Heartbeat is 5s from firmware; allow network/UI delay before showing stale warning.
const OFFLINE_THRESHOLD_MS = 30 * 1000;

/** Live IR only — My Parking reflects hardware, not admin simulation flags on the same row. */
function slotShowsOccupied(slot) {
  return Boolean(slot.sensor_occupied);
}

function formatLastSeen(lastSeen) {
  if (!lastSeen) return 'No signal yet';
  const dt = new Date(lastSeen);
  if (Number.isNaN(dt.getTime())) return 'No signal yet';
  return dt.toLocaleString();
}

export default function HardwareDashboard() {
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    const fetchStatus = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/hardware/status/`, {
          method: 'GET',
          credentials: 'include',
        });
        const payload = await res.json().catch(() => ([]));
        if (!res.ok) throw new Error(payload?.detail || `Failed to fetch hardware status (${res.status})`);
        if (!active) return;
        setSlots(Array.isArray(payload) ? payload : []);
        setError('');
      } catch (err) {
        if (!active) return;
        setError(err?.message || 'Failed to fetch hardware status.');
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchStatus();
    const timer = setInterval(fetchStatus, 2000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const summary = useMemo(() => {
    const occupied = slots.filter((slot) => slotShowsOccupied(slot)).length;
    const free = Math.max(0, slots.length - occupied);
    return { occupied, free };
  }, [slots]);

  return (
    <div className="space-y-6">
      <section className="panel p-5">
        <h2 className="mb-2 text-lg font-semibold text-slate-100">Hardware Slot Status</h2>
        <p className="text-sm text-slate-400">
          Live occupancy from NodeMCU hardware channels via backend sync.
        </p>
      </section>

      <div className="panel flex flex-wrap gap-4 p-4">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-emerald-500" aria-hidden />
          <span className="text-slate-300">
            Free: <strong className="text-white">{summary.free}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-rose-500" aria-hidden />
          <span className="text-slate-300">
            Occupied: <strong className="text-white">{summary.occupied}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-slate-500" aria-hidden />
          <span className="text-slate-300">
            Slots mapped: <strong className="text-white">{slots.length}</strong>
          </span>
        </div>
      </div>

      {error && <p className="status-error">{error}</p>}

      {loading ? (
        <section className="panel p-5">
          <p className="text-sm text-slate-400">Loading hardware slot status...</p>
        </section>
      ) : slots.length === 0 ? (
        <section className="panel p-5">
          <p className="text-sm text-slate-300">
            No hardware-mapped parking spots yet. Ensure the backend has at least one area with four
            spots, then reload (the server maps channels 1–4 automatically). If you use a fresh
            database, visit Book Slot once or run migrations so spots exist.
          </p>
        </section>
      ) : (
        <section aria-label="Hardware parking slots">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {slots.map((slot) => {
              const lastSeen = slot.sensor_last_seen ? new Date(slot.sensor_last_seen) : null;
              const isOffline =
                !lastSeen || Number.isNaN(lastSeen.getTime()) || Date.now() - lastSeen.getTime() > OFFLINE_THRESHOLD_MS;
              const occupied = slotShowsOccupied(slot);
              const statusLabel = occupied ? 'Occupied' : 'Free';

              return (
                <article
                  key={slot.id}
                  className={`rounded-xl border p-4 ${
                    occupied
                      ? 'border-rose-500/40 bg-rose-900/20'
                      : 'border-emerald-500/40 bg-emerald-900/20'
                  }`}
                >
                  <h3 className="text-base font-semibold text-white">{slot.spot_number}</h3>
                  <p className="mt-1 text-sm text-slate-300">Channel: {slot.hardware_channel}</p>
                  <p className={`mt-2 text-sm font-medium ${occupied ? 'text-rose-300' : 'text-emerald-300'}`}>
                    {statusLabel}
                  </p>
                  <p className="mt-2 text-xs text-slate-400">Last seen: {formatLastSeen(slot.sensor_last_seen)}</p>
                  {isOffline && (
                    <p className="mt-2 inline-flex rounded-md bg-amber-500/20 px-2 py-1 text-xs text-amber-200">
                      No recent signal
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAreaDisplayName } from '../../constants/areas';
import { formatDuration, getCountdownState } from '../../utils/time';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

function formatDateTime(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function formatMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `₹${n.toFixed(2)}` : '—';
}

export default function MyBookings() {
  const [tab, setTab] = useState('upcoming'); // upcoming | past | cancelled
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 5000);
    return () => clearInterval(interval);
  }, []);

  const filtered = useMemo(() => {
    const now = new Date(nowTick);
    return items.filter((r) => {
      const start = new Date(r.start_time);
      const isCancelled = r.status === 'cancelled';
      if (tab === 'cancelled') return isCancelled;
      if (tab === 'upcoming') return !isCancelled && !Number.isNaN(start.getTime()) && start > now;
      if (tab === 'past') return !isCancelled && !Number.isNaN(start.getTime()) && start <= now;
      return true;
    });
  }, [items, tab, nowTick]);

  function renderCountdownBadge(r) {
    if (r.status === 'cancelled') return null;
    const state = getCountdownState(r.start_time, r.end_time, new Date(nowTick));
    if (state.phase === 'upcoming' && state.msToStart != null) {
      return (
        <span className="ml-2 rounded-full border border-sky-400/40 bg-sky-500/10 px-2 py-1 text-[11px] font-semibold text-sky-200">
          Starts in {formatDuration(state.msToStart)}
        </span>
      );
    }
    if (state.phase === 'active' && state.msToEnd != null) {
      const lateText = state.isLate && state.lateMs ? ` • Late by ${formatDuration(state.lateMs)}` : '';
      return (
        <span className="ml-2 rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-200">
          Ends in {formatDuration(state.msToEnd)}
          {lateText}
        </span>
      );
    }
    return null;
  }

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE_URL}/reservations/`, { credentials: 'include' });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(payload?.detail || `Failed to load reservations (${res.status})`);
        }
        setItems(Array.isArray(payload) ? payload : []);
      } catch (err) {
        setError(err?.message || 'Failed to load reservations.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  return (
    <section className="panel mx-auto w-full max-w-6xl p-4 sm:p-6">
      <div className="mb-4">
        <h2 className="text-2xl font-bold text-white">My Bookings</h2>
        <p className="mt-1 text-sm text-slate-300">
          View upcoming and past reservations, cancel before start, or extend your time.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {[
          { key: 'upcoming', label: 'Upcoming' },
          { key: 'past', label: 'Past' },
          { key: 'cancelled', label: 'Cancelled' },
        ].map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                active ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {error && <p className="status-error mb-3">{error}</p>}
      {loading && <p className="status-info mb-3">Loading reservations…</p>}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-300">
            <tr className="border-b border-slate-700">
              <th className="py-2 pr-3">Area</th>
              <th className="py-2 pr-3">Slot</th>
              <th className="py-2 pr-3">Start</th>
              <th className="py-2 pr-3">End</th>
              <th className="py-2 pr-3">Timer</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Price</th>
              <th className="py-2">Action</th>
            </tr>
          </thead>
          <tbody className="text-slate-100">
            {filtered.map((r) => (
              <tr key={r.id} className="border-b border-slate-800/70">
                <td className="py-3 pr-3">{getAreaDisplayName(r.area_name)}</td>
                <td className="py-3 pr-3">{r.spot_number}</td>
                <td className="py-3 pr-3">{formatDateTime(r.start_time)}</td>
                <td className="py-3 pr-3">{formatDateTime(r.end_time)}</td>
                <td className="py-3 pr-3">{renderCountdownBadge(r) || <span className="text-slate-500">—</span>}</td>
                <td className="py-3 pr-3">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      r.status === 'cancelled'
                        ? 'bg-red-500/20 text-red-200 border border-red-500/40'
                        : 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/40'
                    }`}
                  >
                    {r.status}
                  </span>
                </td>
                <td className="py-3 pr-3">{formatMoney(r.price_paid)}</td>
                <td className="py-3">
                  <Link
                    to={`/my-bookings/${r.id}`}
                    className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    View
                  </Link>
                </td>
              </tr>
            ))}
            {!loading && !filtered.length && (
              <tr>
                <td colSpan={8} className="py-6 text-center text-slate-400">
                  No reservations found for this tab.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}


import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getAreaDisplayName } from '../../constants/areas';
import { formatDuration, getCountdownState } from '../../utils/time';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

function formatDateTime(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateTimeLocalValue(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

function ceilToNext30(date) {
  const d = new Date(date);
  d.setSeconds(0, 0);
  const minutes = d.getMinutes();
  const remainder = minutes % 30;
  if (remainder !== 0) d.setMinutes(minutes + (30 - remainder));
  return d;
}

function formatMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? `₹${n.toFixed(2)}` : '—';
}

export default function ReservationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [reservation, setReservation] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const canCancel = useMemo(() => {
    if (!reservation) return false;
    if (reservation.status === 'cancelled') return false;
    const now = new Date();
    const start = new Date(reservation.start_time);
    return !Number.isNaN(start.getTime()) && now < start;
  }, [reservation]);

  const extendOptions = useMemo(() => {
    if (!reservation) return [];
    if (reservation.status !== 'confirmed') return [];

    const start = new Date(reservation.start_time);
    const end = new Date(reservation.end_time);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

    const maxEnd = new Date(start.getTime() + 6 * 60 * 60 * 1000); // cap 6h
    const minEnd = new Date(end.getTime() + 30 * 60 * 1000);

    const values = [];
    let cursor = ceilToNext30(minEnd);
    while (cursor <= maxEnd) {
      values.push(cursor);
      cursor = new Date(cursor.getTime() + 30 * 60 * 1000);
    }
    return values;
  }, [reservation]);

  const [newEndValue, setNewEndValue] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE_URL}/reservations/${id}/`, { credentials: 'include' });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload?.detail || `Failed to load reservation (${res.status})`);
        setReservation(payload);
      } catch (err) {
        setError(err?.message || 'Failed to load reservation.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [id]);

  useEffect(() => {
    if (!reservation) return;
    if (!extendOptions.length) {
      setNewEndValue('');
      return;
    }
    setNewEndValue(toDateTimeLocalValue(extendOptions[0]));
  }, [extendOptions, reservation]);

  const handleCancel = async () => {
    if (!reservation) return;
    setActionError(null);
    setActionLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/reservations/${reservation.id}/cancel/`, {
        method: 'POST',
        credentials: 'include',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Cancel failed (${res.status})`);
      setReservation(payload);
    } catch (err) {
      setActionError(err?.message || 'Cancel failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExtend = async () => {
    if (!reservation) return;
    setActionError(null);
    setActionLoading(true);
    try {
      const endIso = new Date(newEndValue).toISOString();
      const res = await fetch(`${API_BASE_URL}/reservations/${reservation.id}/extend/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ end_time: endIso }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Extend failed (${res.status})`);
      setReservation(payload);
    } catch (err) {
      setActionError(err?.message || 'Extend failed.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <section className="panel mx-auto w-full max-w-3xl p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Reservation Details</h2>
          <p className="mt-1 text-sm text-slate-300">Manage cancellation, extension, and receipt details.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-slate-700"
        >
          Back
        </button>
      </div>

      {error && <p className="status-error mb-3">{error}</p>}
      {loading && <p className="status-info mb-3">Loading reservation…</p>}

      {reservation && (
        <>
          {reservation.status !== 'cancelled' && (
            <div className="mb-4 rounded-xl border border-slate-700 bg-slate-950/60 p-4">
              {(() => {
                const state = getCountdownState(
                  reservation.start_time,
                  reservation.end_time,
                  new Date(nowTick),
                );

                if (state.phase === 'upcoming' && state.msToStart != null) {
                  return (
                    <p className="text-sm text-slate-200">
                      <span className="font-semibold text-sky-200">Upcoming:</span> starts in{' '}
                      <span className="font-semibold text-white">{formatDuration(state.msToStart)}</span>
                    </p>
                  );
                }

                if (state.phase === 'active' && state.msToEnd != null) {
                  return (
                    <div className="space-y-1">
                      <p className="text-sm text-slate-200">
                        <span className="font-semibold text-amber-200">Active:</span> ends in{' '}
                        <span className="font-semibold text-white">{formatDuration(state.msToEnd)}</span>
                      </p>
                      {state.isLate && state.lateMs ? (
                        <p className="text-xs text-amber-200/80">
                          Late arrival detected: {formatDuration(state.lateMs)} after start.
                        </p>
                      ) : null}
                    </div>
                  );
                }

                if (state.phase === 'ended') {
                  return (
                    <p className="text-sm text-slate-300">
                      This reservation has ended.
                    </p>
                  );
                }

                return null;
              })()}
            </div>
          )}

          <div className="panel-glass p-4 space-y-2 text-sm">
            <p className="text-slate-200">
              Area:{' '}
              <span className="font-semibold text-white">
                {getAreaDisplayName(reservation.area_name)}
              </span>
            </p>
            <p className="text-slate-200">
              Slot: <span className="font-semibold text-white">{reservation.spot_number}</span>
            </p>
            <p className="text-slate-200">
              Start: <span className="font-semibold text-white">{formatDateTime(reservation.start_time)}</span>
            </p>
            <p className="text-slate-200">
              End: <span className="font-semibold text-white">{formatDateTime(reservation.end_time)}</span>
            </p>
            <p className="text-slate-200">
              Status:{' '}
              <span className="font-semibold text-white">
                {reservation.status}
              </span>
            </p>
            <p className="text-slate-200">
              Price: <span className="font-semibold text-emerald-300">{formatMoney(reservation.price_paid)}</span>
            </p>
          </div>

          <div className="mt-4 panel-glass p-4">
            <h3 className="text-base font-semibold text-white mb-2">Receipt</h3>
            <div className="grid gap-2 text-sm text-slate-200 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Payment reference</div>
                <div className="mt-1 font-mono text-xs text-slate-100 break-all">
                  {reservation.payment_reference || '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-700 bg-slate-900/60 p-3">
                <div className="text-[11px] uppercase tracking-wide text-slate-400">Paid at</div>
                <div className="mt-1 text-sm text-slate-100">
                  {reservation.paid_at ? formatDateTime(reservation.paid_at) : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {actionError && <p className="status-error">{actionError}</p>}

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleCancel}
                disabled={!canCancel || actionLoading}
                className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  canCancel && !actionLoading
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'bg-slate-700 text-slate-300 cursor-not-allowed'
                }`}
              >
                Cancel Reservation
              </button>

              <div className="flex-1 flex gap-2">
                <select
                  value={newEndValue}
                  onChange={(e) => setNewEndValue(e.target.value)}
                  disabled={!extendOptions.length || actionLoading}
                  className="flex-1 rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  {!extendOptions.length && <option value="">No extensions available</option>}
                  {extendOptions.map((d) => (
                    <option key={d.toISOString()} value={toDateTimeLocalValue(d)}>
                      Extend to {formatDateTime(d.toISOString())}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExtend}
                  disabled={!extendOptions.length || actionLoading}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                    extendOptions.length && !actionLoading
                      ? 'bg-blue-600 text-white hover:bg-blue-700'
                      : 'bg-slate-700 text-slate-300 cursor-not-allowed'
                  }`}
                >
                  Extend
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-400">
              Cancellation is allowed only before the start time. Extensions are capped at 6 hours total duration and must not overlap.
            </p>

            <Link to="/my-bookings" className="text-emerald-400 text-sm hover:underline">
              Back to My Bookings
            </Link>
          </div>
        </>
      )}
    </section>
  );
}


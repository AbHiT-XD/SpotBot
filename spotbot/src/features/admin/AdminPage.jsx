import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { getAreaDisplayName } from '../../constants/areas';
import { API_BASE_URL } from '../../shared/api/baseUrl';

function getMockOccupancyFromAreaName(name) {
  const seed = String(name || '')
    .split('')
    .reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return 25 + ((seed * 7) % 55); // 25..79
}

function toOccupancyNumber(area) {
  const raw = area?.current_occupancy_percentage;
  const parsed = Number(raw);
  if (Number.isFinite(parsed)) return parsed;
  return getMockOccupancyFromAreaName(area?.name);
}

export default function AdminPage() {
  const { user } = useAuth();
  const [areas, setAreas] = useState([]);
  const [activeAreaId, setActiveAreaId] = useState(null);
  const [spots, setSpots] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState(null);
  const [reservationsActionError, setReservationsActionError] = useState(null);
  const [reservationActionId, setReservationActionId] = useState(null);
  const [moveOpenId, setMoveOpenId] = useState(null);
  const [moveSpots, setMoveSpots] = useState([]);
  const [moveSpotId, setMoveSpotId] = useState('');
  const [spotsLoading, setSpotsLoading] = useState(false);
  const [spotsError, setSpotsError] = useState(null);
  const [updatingSpotId, setUpdatingSpotId] = useState(null);
  const [spotToast, setSpotToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchAreas = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch(`${API_BASE_URL}/areas/`);
        if (!res.ok) {
          throw new Error(`Failed to load areas: ${res.status}`);
        }
        const data = await res.json();
        const normalized = Array.isArray(data)
          ? data.map((area) => ({
              ...area,
              current_occupancy_percentage: toOccupancyNumber(area),
            }))
          : [];
        setAreas(normalized);
        if (normalized.length > 0) {
          setActiveAreaId((prev) => prev || normalized[0].id);
        }
      } catch (err) {
        setError(err.message || 'Failed to load areas');
      } finally {
        setLoading(false);
      }
    };

    fetchAreas();
  }, []);

  useEffect(() => {
    const fetchReservations = async () => {
      try {
        setReservationsLoading(true);
        setReservationsError(null);
        const res = await fetch(`${API_BASE_URL}/reservations/?scope=all`, { credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.detail || `Failed to load reservations: ${res.status}`);
        setReservations(Array.isArray(data) ? data : []);
      } catch (err) {
        setReservationsError(err.message || 'Failed to load reservations');
        setReservations([]);
      } finally {
        setReservationsLoading(false);
      }
    };

    fetchReservations();
  }, []);

  const refreshReservations = async () => {
    try {
      setReservationsLoading(true);
      setReservationsError(null);
      const res = await fetch(`${API_BASE_URL}/reservations/?scope=all`, { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || `Failed to load reservations: ${res.status}`);
      setReservations(Array.isArray(data) ? data : []);
    } catch (err) {
      setReservationsError(err.message || 'Failed to load reservations');
      setReservations([]);
    } finally {
      setReservationsLoading(false);
    }
  };

  const adminCancelReservation = async (reservationId) => {
    setReservationsActionError(null);
    setReservationActionId(reservationId);
    try {
      const res = await fetch(`${API_BASE_URL}/reservations/${reservationId}/admin-cancel/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ reason: 'Admin override' }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Cancel failed (${res.status})`);
      await refreshReservations();
    } catch (err) {
      setReservationsActionError(err.message || 'Failed to cancel reservation');
    } finally {
      setReservationActionId(null);
    }
  };

  const openMove = async (reservation) => {
    setReservationsActionError(null);
    setMoveOpenId(reservation.id);
    setMoveSpotId('');
    setMoveSpots([]);

    try {
      // Map displayed area_name ("Area A") to the Areas endpoint id
      const code = String(reservation.area_name || '').trim();
      const matched = areas.find((a) => String(a.name).trim() === code);
      if (!matched?.id) {
        throw new Error('Could not resolve area for this reservation.');
      }

      const res = await fetch(`${API_BASE_URL}/spots/?area=${matched.id}`, { credentials: 'include' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Failed to load spots (${res.status})`);

      const available = (Array.isArray(payload) ? payload : []).filter((s) => !s.is_occupied);
      setMoveSpots(available);
      if (available.length) setMoveSpotId(String(available[0].id));
    } catch (err) {
      setReservationsActionError(err.message || 'Failed to load spots for move');
      setMoveOpenId(null);
    }
  };

  const submitMove = async (reservationId) => {
    if (!moveSpotId) return;
    setReservationsActionError(null);
    setReservationActionId(reservationId);
    try {
      const res = await fetch(`${API_BASE_URL}/reservations/${reservationId}/move/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ spot_id: Number(moveSpotId) }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Move failed (${res.status})`);
      setMoveOpenId(null);
      await refreshReservations();
    } catch (err) {
      setReservationsActionError(err.message || 'Failed to move reservation');
    } finally {
      setReservationActionId(null);
    }
  };

  useEffect(() => {
    const fetchSpots = async () => {
      if (!activeAreaId) return;
      try {
        setSpotsLoading(true);
        setSpotsError(null);
        const res = await fetch(`${API_BASE_URL}/spots/?area=${activeAreaId}`);
        if (!res.ok) {
          throw new Error(`Failed to load spots: ${res.status}`);
        }
        const data = await res.json();
        setSpots(Array.isArray(data) ? data : []);
      } catch (err) {
        setSpotsError(err.message || 'Failed to load spots');
      } finally {
        setSpotsLoading(false);
      }
    };

    fetchSpots();
  }, [activeAreaId]);

  const updateSpot = async (spotId, payload) => {
    setUpdatingSpotId(spotId);
    const res = await fetch(`${API_BASE_URL}/spots/${spotId}/`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Failed to update spot: ${res.status}`);
    const updated = await res.json();
    setSpots((prev) => prev.map((spot) => (spot.id === spotId ? updated : spot)));
    setSpotToast(`Slot ${updated.spot_number} updated successfully.`);
    setUpdatingSpotId(null);
  };

  const handleToggleBooked = async (spot) => {
    try {
      await updateSpot(spot.id, { is_occupied: !spot.is_occupied });
    } catch (err) {
      setSpotsError(err.message || 'Failed to toggle booking');
      setUpdatingSpotId(null);
    }
  };

  const handleTogglePremium = async (spot) => {
    try {
      await updateSpot(spot.id, {
        spot_type: spot.spot_type === 'vip' ? 'standard' : 'vip',
      });
    } catch (err) {
      setSpotsError(err.message || 'Failed to toggle premium');
      setUpdatingSpotId(null);
    }
  };

  const handleToggleDisability = async (spot) => {
    try {
      await updateSpot(spot.id, {
        spot_type: spot.spot_type === 'handicap' ? 'standard' : 'handicap',
      });
    } catch (err) {
      setSpotsError(err.message || 'Failed to toggle disability');
      setUpdatingSpotId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5">
        <h1 className="text-xl font-semibold text-amber-100 mb-1">Admin panel</h1>
        <p className="text-slate-300 text-sm">
          You are signed in as <strong className="text-white">{user?.email}</strong> with admin
          privileges. Only admins can toggle hardware simulation controls.
        </p>
      </div>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-slate-200 mb-3">Quick actions</h2>
        <ul className="space-y-2 text-sm">
          <li>
            <Link
              to="/hardware"
              className="text-emerald-400 hover:underline"
            >
              → My Parking dashboard (toggle slots)
            </Link>
          </li>
          <li>
            <Link to="/ml" className="text-sky-400 hover:underline">
              → Smart Parking dashboard
            </Link>
          </li>
        </ul>
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-slate-200 mb-3">Areas overview</h2>
        {error && (
          <p className="text-xs text-red-300 mb-2">
            {error}
          </p>
        )}
        {loading ? (
          <p className="text-sm text-slate-400">Loading areas…</p>
        ) : areas.length === 0 ? (
          <p className="text-sm text-slate-400">
            No areas configured yet. Create them in the Django admin.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs text-slate-200">
              <thead className="border-b border-slate-700 text-slate-400">
                <tr>
                  <th className="py-2 pr-4">Area</th>
                  <th className="py-2 pr-4">Total capacity</th>
                  <th className="py-2 pr-4">Current occupancy (%)</th>
                </tr>
              </thead>
              <tbody>
                {areas.map((area) => (
                  <tr key={area.id} className="border-b border-slate-800">
                    <td className="py-2 pr-4">{getAreaDisplayName(area.name)}</td>
                    <td className="py-2 pr-4">{area.total_capacity}</td>
                    <td className="py-2 pr-4">
                      {Number.isFinite(Number(area.current_occupancy_percentage))
                        ? `${area.current_occupancy_percentage.toFixed(1)}%`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-slate-200 mb-3">Slot controls (admin)</h2>
        <p className="text-xs text-slate-400 mb-4">
          Toggle each slot between Available/Booked and Standard/Premium/Disability.
        </p>
        <div className="mb-4 flex flex-wrap gap-2">
          {areas.map((area) => (
            <button
              key={area.id}
              type="button"
              onClick={() => setActiveAreaId(area.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors ${
                activeAreaId === area.id
                  ? 'bg-blue-600 border-blue-400 text-white'
                  : 'bg-slate-700 border-slate-600 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {getAreaDisplayName(area.name)}
            </button>
          ))}
        </div>
        {spotsError && <p className="status-error mb-2">{spotsError}</p>}
        {spotToast && <p className="status-info mb-2">{spotToast}</p>}
        {spotsLoading ? (
          <p className="text-sm text-slate-400">Loading slots…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs text-slate-200">
              <thead className="border-b border-slate-700 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Slot</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {spots.map((spot) => (
                  <tr key={spot.id} className="border-b border-slate-800">
                    <td className="py-2 pr-3">{spot.spot_number}</td>
                    <td className="py-2 pr-3">
                      {spot.is_occupied ? (
                        <span className="text-red-300">Booked</span>
                      ) : (
                        <span className="text-emerald-300">Available</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {spot.spot_type === 'vip' ? (
                        <span className="text-yellow-300">Premium</span>
                      ) : spot.spot_type === 'handicap' ? (
                        <span className="text-sky-300">Disability</span>
                      ) : (
                        <span className="text-slate-300">Standard</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleBooked(spot)}
                          disabled={updatingSpotId === spot.id}
                          className="rounded bg-slate-700 px-2 py-1 text-[11px] text-slate-100 hover:bg-slate-600 disabled:opacity-50"
                        >
                          {updatingSpotId === spot.id ? 'Saving...' : 'Toggle Booked'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePremium(spot)}
                          disabled={updatingSpotId === spot.id}
                          className="rounded bg-amber-600/80 px-2 py-1 text-[11px] text-white hover:bg-amber-500 disabled:opacity-50"
                        >
                          Toggle Premium
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleDisability(spot)}
                          disabled={updatingSpotId === spot.id}
                          className="rounded bg-sky-600/80 px-2 py-1 text-[11px] text-white hover:bg-sky-500 disabled:opacity-50"
                        >
                          Toggle Disability
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-slate-200 mb-3">Reservations (admin)</h2>
        <p className="text-xs text-slate-400 mb-4">
          View all reservations across areas, including cancellations and payment references.
        </p>
        {reservationsActionError && <p className="status-error mb-2">{reservationsActionError}</p>}
        {reservationsError && <p className="status-error mb-2">{reservationsError}</p>}
        {reservationsLoading ? (
          <p className="text-sm text-slate-400">Loading reservations…</p>
        ) : reservations.length === 0 ? (
          <p className="text-sm text-slate-400">No reservations found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs text-slate-200">
              <thead className="border-b border-slate-700 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Area</th>
                  <th className="py-2 pr-3">Slot</th>
                  <th className="py-2 pr-3">Start</th>
                  <th className="py-2 pr-3">End</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Payment ref</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((r) => (
                  <tr key={r.id} className="border-b border-slate-800">
                    <td className="py-2 pr-3 text-slate-100">{r.user_email || '—'}</td>
                    <td className="py-2 pr-3">{getAreaDisplayName(r.area_name)}</td>
                    <td className="py-2 pr-3">{r.spot_number}</td>
                    <td className="py-2 pr-3">
                      {r.start_time ? new Date(r.start_time).toLocaleString() : '—'}
                    </td>
                    <td className="py-2 pr-3">
                      {r.end_time ? new Date(r.end_time).toLocaleString() : '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full px-2 py-1 text-[11px] font-semibold border ${
                          r.status === 'cancelled'
                            ? 'bg-red-500/10 border-red-500/40 text-red-200'
                            : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-100 break-all max-w-[280px]">
                      {r.payment_reference || '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-col gap-1">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={reservationActionId === r.id || r.status === 'cancelled'}
                            onClick={() => adminCancelReservation(r.id)}
                            className="rounded bg-red-600/80 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-600 disabled:opacity-50"
                          >
                            {reservationActionId === r.id ? 'Saving…' : 'Force Cancel'}
                          </button>
                          <button
                            type="button"
                            disabled={reservationActionId === r.id || r.status === 'cancelled'}
                            onClick={() => (moveOpenId === r.id ? setMoveOpenId(null) : openMove(r))}
                            className="rounded bg-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-600 disabled:opacity-50"
                          >
                            {moveOpenId === r.id ? 'Close Move' : 'Move'}
                          </button>
                        </div>

                        {moveOpenId === r.id && (
                          <div className="flex gap-2 items-center">
                            <select
                              value={moveSpotId}
                              onChange={(e) => setMoveSpotId(e.target.value)}
                              className="rounded border border-slate-600 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
                            >
                              {moveSpots.length === 0 && <option value="">No available spots</option>}
                              {moveSpots.map((s) => (
                                <option key={s.id} value={String(s.id)}>
                                  {s.spot_number}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!moveSpotId || reservationActionId === r.id}
                              onClick={() => submitMove(r.id)}
                              className="rounded bg-blue-600/90 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-600 disabled:opacity-50"
                            >
                              Confirm
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel p-5">
        <h2 className="text-lg font-semibold text-slate-200 mb-2">About admin access</h2>
        <p className="text-slate-400 text-sm">
          Admin users can use the simulation controls on the My Parking page to toggle parking
          slot occupancy. Regular users can view slot status but cannot change it. Replace this
          with your own backend auth and roles when you connect a real API.
        </p>
      </section>
    </div>
  );
}

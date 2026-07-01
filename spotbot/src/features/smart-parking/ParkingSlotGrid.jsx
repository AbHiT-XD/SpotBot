import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useBooking } from '../../contexts/BookingContext';
import { useAuth } from '../../contexts/AuthContext';
import { getAreaCodeFromName, getAreaDisplayName } from '../../constants/areas';
import { API_BASE_URL } from '../../shared/api/baseUrl';
import { fetchSpotsForBooking } from '../../shared/api/spots';
const TOTAL_SLOTS = 50;
const COLUMNS = 10;
const ROWS = 5;

function formatHHMM(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function randomFromSeed(seed) {
  const raw = Math.sin(seed) * 10000;
  return raw - Math.floor(raw);
}

function generateSlotsForArea(areaCode) {
  const premiumCount = 10; // Bottom row nearest gate

  return Array.from({ length: TOTAL_SLOTS }, (_, index) => {
    const slotNumber = index + 1;
    const isClosestToGate = slotNumber > TOTAL_SLOTS - premiumCount;
    const slotId = `${areaCode}-${slotNumber}`;

    if (isClosestToGate) {
      const premiumBooked = randomFromSeed(slotNumber * areaCode.charCodeAt(0) * 7) < 0.35;
      return {
        id: slotId,
        status: premiumBooked ? 'booked' : 'premium',
        isClosestToGate: true,
      };
    }

    const randomValue = randomFromSeed(slotNumber * areaCode.charCodeAt(0));
    const status = randomValue > 0.27 ? 'available' : 'booked';

    return {
      id: slotId,
      status,
      isClosestToGate: false,
    };
  });
}

function toUiSlots(areaCode, spots) {
  return spots.map((spot, index) => {
    const spotLabel = spot.spot_number || `${areaCode}-${index + 1}`;
    const normalizedId = String(spotLabel).includes('-') ? spotLabel : `${areaCode}-${spotLabel}`;
    const isPremium = String(spot.spot_type).toLowerCase() === 'vip';
    const isHandicap = String(spot.spot_type).toLowerCase() === 'handicap';
    return {
      id: normalizedId,
      backendId: spot.id || null,
      status: spot.is_occupied ? 'booked' : isHandicap ? 'handicap' : isPremium ? 'premium' : 'available',
      isClosestToGate: isPremium,
      isHandicap,
    };
  });
}

function getSlotClasses(slot, isSelected) {
  if (slot.status === 'booked') {
    return 'bg-red-500 text-white opacity-40 cursor-not-allowed';
  }

  if (slot.status === 'handicap') {
    return 'bg-gradient-to-r from-sky-400 to-sky-500 text-sky-950 shadow-md font-bold';
  }

  if (slot.status === 'premium') {
    return 'bg-gradient-to-r from-yellow-400 to-yellow-500 text-yellow-900 shadow-md font-bold';
  }

  return 'bg-green-500 text-white hover:-translate-y-0.5 hover:bg-green-600 active:scale-[0.98] transition-all';
}

function SlotSkeletonGrid() {
  return (
    <div className="grid min-w-[720px] gap-2 sm:gap-3" style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}>
      {Array.from({ length: 30 }).map((_, index) => (
        <div key={index} className="h-12 animate-pulse rounded-lg bg-slate-700/70" />
      ))}
    </div>
  );
}

export default function ParkingSlotGrid() {
  const navigate = useNavigate();
  const { booking, setBooking } = useBooking();
  const { user } = useAuth();
  const [areas, setAreas] = useState([]);
  const [activeAreaId, setActiveAreaId] = useState(null);
  const [activeArea, setActiveArea] = useState(booking.selectedArea || 'A');
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [backendSlots, setBackendSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState(null);
  const [confirmError, setConfirmError] = useState(null);

  // Prevent direct access: user must come from Smart Parking prediction flow.
  if (!booking.startTime || !booking.endTime) {
    return (
      <Navigate
        to="/ml"
        replace
        state={{ message: 'Please get predictions first, then proceed to Book Slot.' }}
      />
    );
  }

  useEffect(() => {
    const fetchAreas = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/areas/`);
        if (!res.ok) return;
        const data = await res.json();
        const normalizedAreas = Array.isArray(data) ? data : [];
        setAreas(normalizedAreas);
        if (normalizedAreas.length > 0) {
          const preferred = normalizedAreas.find(
            (area) => getAreaCodeFromName(area.name) === activeArea,
          );
          const areaToUse = preferred || normalizedAreas[0];
          setActiveArea(getAreaCodeFromName(areaToUse.name));
          setActiveAreaId(areaToUse.id);
        }
      } catch {
        // Fall back to local mock slots if API is unavailable.
      }
    };
    fetchAreas();
  }, []);

  useEffect(() => {
    const fetchSpots = async () => {
      if (!activeAreaId) return;
      try {
        setSlotsLoading(true);
        setSlotsError(null);
        const data = await fetchSpotsForBooking(activeAreaId, {
          startTime: booking.startTime,
          endTime: booking.endTime,
        });
        setBackendSlots(data);
      } catch (err) {
        setSlotsError(err.message || 'Failed to load backend slots');
        setBackendSlots([]);
      } finally {
        setSlotsLoading(false);
      }
    };
    fetchSpots();
  }, [activeAreaId, booking.startTime, booking.endTime]);

  const slots = useMemo(() => {
    if (backendSlots.length > 0) return toUiSlots(activeArea, backendSlots);
    return generateSlotsForArea(activeArea);
  }, [activeArea, backendSlots]);

  useEffect(() => {
    setSelectedSlot(null);
  }, [activeArea]);

  useEffect(() => {
    if (!booking.selectedSlot) return;
    if (!String(booking.selectedSlot).startsWith(`${activeArea}-`)) return;
    const fromGrid = slots.find((slot) => slot.id === booking.selectedSlot);
    if (fromGrid && fromGrid.status !== 'booked') setSelectedSlot(fromGrid);
  }, [activeArea, booking.selectedSlot, slots]);

  const handleSlotClick = (slot) => {
    if (slot.status === 'booked') return;
    setSelectedSlot((current) => {
      const next = current?.id === slot.id ? null : slot;
      setBooking({
        ...booking,
        selectedArea: activeArea,
        selectedAreaId: activeAreaId,
        selectedSlot: next?.id || null,
        selectedSpotId: next?.backendId || null,
      });
      return next;
    });
  };

  const handleReserve = () => {
    setConfirmError(null);
    if (!selectedSlot) return;

    // We need a backend spot id for time-slot booking.
    if (!selectedSlot.backendId) {
      setConfirmError('Backend slot IDs are unavailable. Please reload slots and select again.');
      return;
    }

    if (selectedSlot.status === 'handicap' && !user?.disability_verified) {
      setBooking({
        ...booking,
        selectedArea: activeArea,
        selectedAreaId: activeAreaId,
        selectedSlot: selectedSlot.id,
        selectedSpotId: selectedSlot.backendId || booking.selectedSpotId || null,
      });
      navigate('/verify-disability?next=/payment');
      return;
    }
    setBooking({
      ...booking,
      selectedArea: activeArea,
      selectedAreaId: activeAreaId,
      selectedSlot: selectedSlot.id,
      selectedSpotId: selectedSlot.backendId || booking.selectedSpotId || null,
    });
    navigate('/payment');
  };

  return (
    <section className="panel mx-auto w-full max-w-6xl p-4 sm:p-6">
      <div className="mb-4">
        <h2 className="text-2xl font-bold text-white">Manual Parking Slot Selection</h2>
        <p className="mt-1 text-sm text-slate-300">
          Pick an area and choose your exact spot.
        </p>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {(areas.length > 0 ? areas.map((item) => getAreaCodeFromName(item.name)) : ['A', 'B', 'C', 'D', 'E', 'F']).map((area) => {
          const isActive = area === activeArea;
          return (
            <button
              key={area}
              type="button"
              onClick={() => {
                setActiveArea(area);
                const matchedArea = areas.find((item) => getAreaCodeFromName(item.name) === area);
                setActiveAreaId(matchedArea?.id || null);
                setBooking({
                  ...booking,
                  selectedArea: area,
                  selectedSlot: null,
                });
              }}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {getAreaDisplayName(area)}
            </button>
          );
        })}
      </div>
      {slotsError && <p className="status-error mb-3">{slotsError}</p>}
      {slotsLoading && <p className="status-info mb-3">Syncing slots from backend...</p>}
      {confirmError && <p className="status-error mb-3">{confirmError}</p>}

      <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-700 px-3 py-1 text-slate-100">
          <span className="h-4 w-4 rounded bg-green-500" />
          Available
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-700 px-3 py-1 text-slate-100">
          <span className="h-4 w-4 rounded bg-red-500 opacity-60" />
          Booked
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-700 px-3 py-1 text-slate-100">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-gradient-to-r from-yellow-400 to-yellow-500 text-[10px] text-yellow-900">
            ★
          </span>
          Premium (Near gate)
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-700 px-3 py-1 text-slate-100">
          <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-gradient-to-r from-sky-400 to-sky-500 text-[10px] text-sky-950">
            ♿
          </span>
          Disability
        </span>
      </div>

      <div className="panel-glass p-4">
        <div className="overflow-x-auto pb-2">
          {slotsLoading ? (
            <SlotSkeletonGrid />
          ) : (
            <div
              className="grid min-w-[720px] gap-2 sm:gap-3"
              style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
            >
          {slots.map((slot, index) => {
            const isSelected = selectedSlot?.id === slot.id;
            const isBooked = slot.status === 'booked';
            const isPremium = slot.isClosestToGate;
            const isHandicap = slot.status === 'handicap';
            const rowNumber = Math.floor(index / COLUMNS) + 1;

            return (
              <button
                key={slot.id}
                type="button"
                disabled={isBooked}
                onClick={() => handleSlotClick(slot)}
                className={`relative rounded-lg px-2 py-3 text-xs sm:text-sm font-semibold transition-all ${
                  getSlotClasses(slot, isSelected)
                } ${
                  isSelected
                    ? 'ring-4 ring-blue-500 z-10 scale-[1.03] shadow-soft'
                    : ''
                }`}
                aria-pressed={isSelected}
                aria-label={`Area ${activeArea} slot ${slot.id} ${slot.status}`}
              >
                <span>{slot.id}</span>
                {isPremium && (
                  <span className="absolute right-1 top-1 text-[10px]" aria-hidden>
                    ⭐
                  </span>
                )}
                {isHandicap && (
                  <span className="absolute left-1 top-1 text-[10px]" aria-hidden>
                    ♿
                  </span>
                )}
                {rowNumber === ROWS && (
                  <span className="absolute left-1 top-1 rounded bg-sky-950/70 px-1 text-[9px] text-sky-200">
                    Gate side
                  </span>
                )}
              </button>
            );
          })}
            </div>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-sky-400 bg-sky-500/20 px-4 py-2 text-center text-sm font-semibold text-sky-200">
          Entry / Exit Gate
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-slate-700 bg-slate-900/70 p-4">
        <p className="text-sm text-slate-200">
          Selected Area: <span className="font-semibold">{getAreaDisplayName(activeArea)}</span> | Selected Slot:{' '}
          <span className="font-semibold">{selectedSlot?.id || 'None'}</span>
        </p>
        {(booking.startTime && booking.endTime) && (
          <p className="mt-1 text-xs text-slate-400">
            Time block: {formatHHMM(booking.startTime)} - {formatHHMM(booking.endTime)}
          </p>
        )}
        {booking.dynamicPrice != null && (
          <p className="mt-1 text-xs text-slate-400">
            Predicted price at selection time: ₹{Number(booking.dynamicPrice).toFixed(2)}
          </p>
        )}
        <button
          type="button"
          disabled={!selectedSlot || !selectedSlot?.backendId}
          onClick={handleReserve}
          className={`mt-3 w-full rounded-lg px-4 py-3 text-sm font-semibold transition-all ${
            selectedSlot && selectedSlot?.backendId
              ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md'
              : 'bg-slate-600 text-slate-300 cursor-not-allowed'
          }`}
        >
          Confirm Reservation
        </button>
      </div>
    </section>
  );
}

import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBooking } from '../../contexts/BookingContext';
import { getAreaCodeFromName, getAreaDisplayName } from '../../constants/areas';
import { getBookingStartTimeError } from '../../utils/time';
import { fetchPredictions } from '../../shared/api/predict';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateTimeLocalValue(date) {
  // datetime-local expects: YYYY-MM-DDTHH:mm (local time, no timezone suffix).
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

function floorTo30(date) {
  const d = new Date(date);
  d.setSeconds(0, 0);
  const minutes = d.getMinutes();
  d.setMinutes(minutes - (minutes % 30));
  return d;
}

function formatHHMM(isoOrDate) {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function validateTimeBlock(startIso, endIso) {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { detail: 'Enter a valid start and end time.' };
  }

  const now = new Date();

  const errors = {};

  // Strict 00/30 minute rounding.
  if (![0, 30].includes(start.getMinutes())) {
    errors.start_time = 'Start minutes must be exactly 00 or 30.';
  }
  if (![0, 30].includes(end.getMinutes())) {
    errors.end_time = 'End minutes must be exactly 00 or 30.';
  }

  // End must be strictly after start.
  if (!(end > start)) {
    errors.end_time = 'End time must be strictly after start time.';
  }

  const startWindowError = getBookingStartTimeError(start, now);
  if (startWindowError) {
    errors.start_time = startWindowError;
  }

  if (Object.keys(errors).length) {
    return { errors };
  }

  return null;
}

function PredictionSkeletonCards() {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="panel-glass animate-pulse p-4">
          <div className="mb-3 h-4 w-28 rounded bg-slate-700/80" />
          <div className="mb-4 h-3 w-40 rounded bg-slate-700/60" />
          <div className="mb-4 h-2.5 rounded bg-slate-700/80" />
          <div className="h-9 w-full rounded-xl bg-slate-700/70" />
        </div>
      ))}
    </div>
  );
}

export default function MLDashboard() {
  const navigate = useNavigate();
  const { setBooking } = useBooking();

  const [startTimeValue, setStartTimeValue] = useState(() => {
    const now = new Date();
    // Earliest aligned start still allowed by backend grace (current half-hour block).
    const minStart = floorTo30(now);
    const maxStart = floorTo30(
      new Date(now.getTime() + 24 * 60 * 60 * 1000 - 30 * 60 * 1000),
    );
    const initialStart = minStart <= maxStart ? minStart : maxStart;
    return toDateTimeLocalValue(initialStart);
  });

  const [endTimeValue, setEndTimeValue] = useState(() => {
    const now = new Date();
    const minStart = floorTo30(now);
    const maxEnd = floorTo30(new Date(now.getTime() + 24 * 60 * 60 * 1000));
    const initialEndCandidate = new Date(minStart.getTime() + 60 * 60 * 1000);
    const initialEnd =
      initialEndCandidate <= maxEnd
        ? initialEndCandidate
        : new Date(minStart.getTime() + 30 * 60 * 1000);
    return toDateTimeLocalValue(initialEnd);
  });

  const [activeStartTimeIso, setActiveStartTimeIso] = useState(null);
  const [activeEndTimeIso, setActiveEndTimeIso] = useState(null);

  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [error, setError] = useState(null);
  const [timeFieldErrors, setTimeFieldErrors] = useState({});

  const handleGetPredictions = async (e) => {
    e.preventDefault();
    setError(null);
    setSelectedBooking(null);
    setTimeFieldErrors({});
    setLoading(true);
    try {
      const start = new Date(startTimeValue);
      const end = new Date(endTimeValue);
      const startIso = start.toISOString();
      const endIso = end.toISOString();

      const validation = validateTimeBlock(startIso, endIso);
      if (validation?.errors) {
        setTimeFieldErrors(validation.errors);
        setPredictions([]);
        return;
      }

      setActiveStartTimeIso(startIso);
      setActiveEndTimeIso(endIso);
      let data;

      try {
        data = await fetchPredictions(startIso, endIso);
      } catch (apiError) {
        throw new Error(
          apiError?.message ||
            'Could not connect to ML API. Ensure Django is running at /api/predict/.',
        );
      }

      setPredictions(data);
    } catch (err) {
      setError(
        err?.message || 'Something went wrong while fetching predictions. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const recommendedArea = useMemo(() => {
    if (!predictions.length) return null;
    return predictions.reduce((best, current) =>
      current.predicted_occupancy < best.predicted_occupancy ? current : best,
    );
  }, [predictions]);

  const handleReserve = (areaPrediction) => {
    if (!activeStartTimeIso || !activeEndTimeIso) return;
    setSelectedBooking({
      ...areaPrediction,
      startTime: activeStartTimeIso,
      endTime: activeEndTimeIso,
    });
    setBooking({
      selectedArea: getAreaCodeFromName(areaPrediction.area_name),
      selectedSlot: null,
      startTime: activeStartTimeIso,
      endTime: activeEndTimeIso,
      dynamicPrice: areaPrediction.dynamic_price,
    });
    navigate('/book-slot');
  };

  const getOccupancyColor = (value) => {
    if (value < 35) return 'bg-emerald-500';
    if (value < 70) return 'bg-amber-400';
    return 'bg-red-500';
  };

  const getOccupancyLabelColor = (value) => {
    if (value < 35) return 'text-emerald-400';
    if (value < 70) return 'text-amber-300';
    return 'text-red-300';
  };

  const now = new Date();
  const startMinValue = toDateTimeLocalValue(floorTo30(now));
  const startMaxDate = floorTo30(new Date(now.getTime() + 24 * 60 * 60 * 1000 - 30 * 60 * 1000));
  const startMaxValue = toDateTimeLocalValue(startMaxDate);
  const endMaxValue = toDateTimeLocalValue(floorTo30(new Date(now.getTime() + 24 * 60 * 60 * 1000)));
  const endMinValue = (() => {
    const start = new Date(startTimeValue);
    if (Number.isNaN(start.getTime())) return undefined;
    return toDateTimeLocalValue(new Date(start.getTime() + 30 * 60 * 1000));
  })();

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="panel-glass flex flex-col gap-4 p-6 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="mb-1 text-2xl font-bold text-slate-100">
            Smart Parking – AI Booking (Navi Mumbai International Airport (NMIA))
          </h1>
          <p className="text-sm text-slate-300/90">
            Choose your arrival time, let the model predict occupancy for each area, and reserve the
            best spot instantly.
          </p>
        </div>
      </section>

      {/* Time selection + Get Predictions */}
      <section className="panel p-6">
        <h2 className="text-lg font-semibold text-slate-100 mb-3">
          1. Choose time block
        </h2>
        <p className="text-sm text-slate-400 mb-4">
          Select a start and end time in strict 30-minute intervals. Predictions are computed from
          the selected `start_time`.
        </p>

        <form onSubmit={handleGetPredictions} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="start-time">
                Start Time
              </label>
              <input
                id="start-time"
                type="datetime-local"
                step={1800}
                min={startMinValue}
                max={startMaxValue}
                value={startTimeValue}
                onChange={(e) => {
                  setTimeFieldErrors({});
                  setStartTimeValue(e.target.value);
                  const start = new Date(e.target.value);
                  const end = new Date(endTimeValue);
                  if (
                    !Number.isNaN(start.getTime()) &&
                    !Number.isNaN(end.getTime()) &&
                    end <= start
                  ) {
                    const nextEnd = new Date(start.getTime() + 30 * 60 * 1000);
                    setEndTimeValue(toDateTimeLocalValue(nextEnd));
                  }
                }}
                className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
                onBlur={() => {
                  const start = new Date(startTimeValue);
                  const end = new Date(endTimeValue);
                  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
                  const validation = validateTimeBlock(start.toISOString(), end.toISOString());
                  if (validation?.errors) setTimeFieldErrors(validation.errors);
                }}
              />
              {timeFieldErrors?.start_time && (
                <p className="mt-1 text-xs text-red-200">{timeFieldErrors.start_time}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1" htmlFor="end-time">
                End Time
              </label>
              <input
                id="end-time"
                type="datetime-local"
                step={1800}
                min={endMinValue}
                max={endMaxValue}
                value={endTimeValue}
                onChange={(e) => {
                  setTimeFieldErrors({});
                  setEndTimeValue(e.target.value);
                }}
                className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
                onBlur={() => {
                  const start = new Date(startTimeValue);
                  const end = new Date(endTimeValue);
                  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
                  const validation = validateTimeBlock(start.toISOString(), end.toISOString());
                  if (validation?.errors) setTimeFieldErrors(validation.errors);
                }}
              />
              {timeFieldErrors?.end_time && (
                <p className="mt-1 text-xs text-red-200">{timeFieldErrors.end_time}</p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Getting predictions…' : 'Get Predictions'}
            </button>

            {activeStartTimeIso && activeEndTimeIso && (
              <p className="text-xs text-slate-400">
                Predicting between{' '}
                <span className="font-medium text-slate-200">
                  {formatHHMM(activeStartTimeIso)} and {formatHHMM(activeEndTimeIso)}
                </span>
              </p>
            )}
          </div>
        </form>

        {error && (
          <p className="status-error mt-3">
            {error}
          </p>
        )}
      </section>

      {/* Prediction results */}
      <section className="panel p-6">
        <h2 className="text-lg font-semibold text-slate-100 mb-3">
          2. AI-predicted occupancy by area
        </h2>
        <p className="text-sm text-slate-400 mb-4">
          Lower occupancy means more available spots and typically better pricing. We automatically
          highlight the best area for you.
        </p>

        {loading && <PredictionSkeletonCards />}

        {!predictions.length && !loading && (
          <p className="text-sm text-slate-500 italic">
            Run predictions to see recommended areas and prices.
          </p>
        )}

        {predictions.length > 0 && !loading && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {predictions.map((item) => {
              const isRecommended =
                recommendedArea &&
                item.area_name === recommendedArea.area_name &&
                item.predicted_occupancy === recommendedArea.predicted_occupancy;

              const barColor = getOccupancyColor(item.predicted_occupancy);
              const labelColor = getOccupancyLabelColor(item.predicted_occupancy);

              return (
                <div
                  key={item.area_name}
                  className={`relative rounded-2xl border p-4 bg-slate-950/80 shadow-xl transition-all duration-300 hover:-translate-y-0.5 ${
                    isRecommended
                      ? 'border-emerald-400/80 ring-2 ring-emerald-400/40'
                      : 'border-slate-700'
                  }`}
                >
                  {isRecommended && (
                    <div className="absolute -top-3 left-3 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-3 py-1 text-xs font-semibold text-slate-950 shadow-soft">
                      <span>Recommended by AI</span>
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2 mb-3 pt-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-100">
                        {getAreaDisplayName(item.area_name)}
                      </h3>
                      <p className="text-xs text-slate-400">
                        Predicting occupancy for this area between{' '}
                        <span className="font-medium text-slate-200">
                          {activeStartTimeIso ? formatHHMM(activeStartTimeIso) : '—'}
                        </span>{' '}
                        and{' '}
                        <span className="font-medium text-slate-200">
                          {activeEndTimeIso ? formatHHMM(activeEndTimeIso) : '—'}
                        </span>
                      </p>
                    </div>
                    <div className={`text-sm font-semibold ${labelColor}`}>
                      {item.predicted_occupancy.toFixed(0)}%
                    </div>
                  </div>

                  {/* Occupancy progress bar */}
                  <div className="mb-4">
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>Occupancy</span>
                      <span>0% — 100%</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${barColor} transition-all`}
                        style={{ width: `${item.predicted_occupancy}%` }}
                      />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 flex justify-between">
                      <span>More green = more empty</span>
                      <span>More red = crowded</span>
                    </div>
                  </div>

                  {/* Price & CTA */}
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] uppercase tracking-wide text-slate-400">
                        Dynamic price
                      </div>
                      <div className="text-sm font-semibold text-slate-100">
                        ₹{item.dynamic_price.toFixed(2)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleReserve(item)}
                      className="btn-secondary text-emerald-300 border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20"
                    >
                      Reserve Spot
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
import { createContext, useContext, useMemo, useState } from 'react';

const BOOKING_STORAGE_KEY = 'spotbot_booking_state';

const initialBooking = {
  selectedArea: null,
  selectedAreaId: null,
  selectedSlot: null,
  selectedSpotId: null,
  predictionTime: null,
  startTime: null,
  endTime: null,
  reservationId: null,
  paymentReference: null,
  paymentStatus: null,
  dynamicPrice: null,
};

function getStoredBooking() {
  try {
    const raw = sessionStorage.getItem(BOOKING_STORAGE_KEY);
    return raw ? { ...initialBooking, ...JSON.parse(raw) } : initialBooking;
  } catch {
    return initialBooking;
  }
}

const BookingContext = createContext(null);

export function BookingProvider({ children }) {
  const [booking, setBookingState] = useState(getStoredBooking);

  const setBooking = (nextBooking) => {
    const merged = { ...initialBooking, ...nextBooking };
    setBookingState(merged);
    sessionStorage.setItem(BOOKING_STORAGE_KEY, JSON.stringify(merged));
  };

  const clearBooking = () => {
    setBookingState(initialBooking);
    sessionStorage.removeItem(BOOKING_STORAGE_KEY);
  };

  const value = useMemo(
    () => ({
      booking,
      setBooking,
      clearBooking,
    }),
    [booking],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

export function useBooking() {
  const ctx = useContext(BookingContext);
  if (!ctx) throw new Error('useBooking must be used within BookingProvider');
  return ctx;
}

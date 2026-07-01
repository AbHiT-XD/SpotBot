import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useBooking } from '../../contexts/BookingContext';
import { getAreaDisplayName } from '../../constants/areas';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
const METHODS = ['card', 'upi', 'wallet', 'netbanking'];

function formatHHMM(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function isValidExpiry(value) {
  const match = value.trim().match(/^(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) return false;
  const month = Number(match[1]);
  return month >= 1 && month <= 12;
}

export default function DummyPaymentGateway() {
  const navigate = useNavigate();
  const { booking, setBooking, clearBooking } = useBooking();
  const [isPaying, setIsPaying] = useState(false);
  const [isPaid, setIsPaid] = useState(false);
  const [error, setError] = useState(null);
  const [method, setMethod] = useState('card');
  const [cardNumber, setCardNumber] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [upiId, setUpiId] = useState('');
  const [walletName, setWalletName] = useState('');
  const [bankName, setBankName] = useState('');

  if (!booking.selectedArea || !booking.selectedSlot) {
    return <Navigate to="/book-slot" replace />;
  }

  const payableAmount = Number(booking.dynamicPrice ?? 50).toFixed(2);
  const cardDigits = cardNumber.replace(/\s+/g, '');
  const isCardValid =
    /^\d{16}$/.test(cardDigits) &&
    cardName.trim().length >= 2 &&
    isValidExpiry(cardExpiry) &&
    /^\d{3}$/.test(cardCvv.trim());
  const isUpiValid = /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z0-9.\-]{2,}$/.test(upiId.trim());
  const isWalletValid = walletName.trim().length > 0;
  const isNetBankingValid = bankName.trim().length > 0;
  const isMethodValid =
    method === 'card'
      ? isCardValid
      : method === 'upi'
        ? isUpiValid
        : method === 'wallet'
          ? isWalletValid
          : isNetBankingValid;

  const handlePayNow = async () => {
    if (!isMethodValid) {
      setError('Enter required details for the selected payment method.');
      return;
    }
    setError(null);
    setIsPaying(true);
    try {
      if (!booking.selectedSpotId) throw new Error('No slot selected.');
      if (!booking.startTime || !booking.endTime) throw new Error('Select a valid time block.');

      const res = await fetch(`${API_BASE_URL}/booking/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          spot_id: booking.selectedSpotId,
          start_time: booking.startTime,
          end_time: booking.endTime,
          price_paid: payableAmount,
        }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        const pickFirstError = (obj) => {
          if (!obj || typeof obj !== 'object') return null;
          const keys = Object.keys(obj);
          for (const k of keys) {
            const v = obj[k];
            if (!v) continue;
            if (typeof v === 'string') return v;
            if (Array.isArray(v) && v.length) return String(v[0]);
          }
          return null;
        };

        const detail =
          payload?.detail ||
          payload?.message ||
          (Array.isArray(payload?.non_field_errors) ? payload.non_field_errors[0] : null) ||
          (Array.isArray(payload?.start_time) ? payload.start_time[0] : payload?.start_time) ||
          (Array.isArray(payload?.end_time) ? payload.end_time[0] : payload?.end_time) ||
          pickFirstError(payload);

        throw new Error(detail || `Booking failed (${res.status})`);
      }
      const payload = await res.json().catch(() => ({}));
      setBooking({
        ...booking,
        reservationId: payload?.id ?? null,
        paymentReference: payload?.payment_reference ?? null,
        paymentStatus: payload?.status ?? 'confirmed',
      });
      await new Promise((resolve) => setTimeout(resolve, 900));
      setIsPaid(true);
    } catch (err) {
      setError(err.message || 'Payment failed. Please try again.');
    } finally {
      setIsPaying(false);
    }
  };

  const handleDone = () => {
    clearBooking();
    navigate('/ml', { replace: true });
  };

  return (
    <section className="panel mx-auto w-full max-w-xl p-6">
      <h2 className="text-2xl font-bold text-white">Secure Payment Checkout</h2>
      <p className="mt-1 text-sm text-slate-300">
        Complete payment to confirm your parking reservation.
      </p>

      <div className="panel-glass mt-5 space-y-2 p-4 text-sm">
        <p className="text-slate-200">
          Area: <span className="font-semibold text-white">{getAreaDisplayName(booking.selectedArea)}</span>
        </p>
        <p className="text-slate-200">
          Slot: <span className="font-semibold text-white">{booking.selectedSlot}</span>
        </p>
        {booking.startTime && booking.endTime && (
          <p className="text-slate-200">
            Time block:{' '}
            <span className="font-semibold text-white">
              {formatHHMM(booking.startTime)} - {formatHHMM(booking.endTime)}
            </span>
          </p>
        )}
        <p className="text-slate-200">
          Amount: <span className="font-semibold text-emerald-300">₹{payableAmount}</span>
        </p>
      </div>

      {!isPaid ? (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {METHODS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setMethod(item);
                  setError(null);
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  method === item
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                }`}
              >
                {item === 'card' && 'Credit/Debit Card'}
                {item === 'upi' && 'UPI'}
                {item === 'wallet' && 'Wallet'}
                {item === 'netbanking' && 'Net Banking'}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-400">
            {method === 'card' && 'Use your card number, holder name, expiry, and CVV.'}
            {method === 'upi' && 'Enter a valid UPI handle in name@bank format.'}
            {method === 'wallet' && 'Choose a wallet provider.'}
            {method === 'netbanking' && 'Choose a bank for secure redirection.'}
          </p>

          {method === 'card' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                value={cardNumber}
                onChange={(e) =>
                  setCardNumber(
                    e.target.value
                      .replace(/\D/g, '')
                      .slice(0, 16)
                      .replace(/(\d{4})(?=\d)/g, '$1 '),
                  )
                }
                className="sm:col-span-2 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                placeholder="Card number"
              />
              <input
                value={cardName}
                onChange={(e) => setCardName(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                placeholder="Card holder name"
              />
              <input
                value={cardExpiry}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                  const formatted =
                    digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
                  setCardExpiry(formatted);
                }}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                placeholder="MM/YY"
              />
              <input
                value={cardCvv}
                onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 3))}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                placeholder="CVV"
              />
            </div>
          )}

          {method === 'upi' && (
            <input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
              placeholder="name@upi"
            />
          )}

          {method === 'wallet' && (
            <select
              value={walletName}
              onChange={(e) => setWalletName(e.target.value)}
              className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
            >
              <option value="">Select wallet</option>
              <option>Paytm</option>
              <option>PhonePe Wallet</option>
              <option>Amazon Pay</option>
            </select>
          )}

          {method === 'netbanking' && (
            <select
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
            >
              <option value="">Select bank</option>
              <option>HDFC</option>
              <option>ICICI</option>
              <option>SBI</option>
              <option>Axis</option>
            </select>
          )}

          {error && <p className="status-error">{error}</p>}

          <div className="flex gap-2">
            <Link
              to="/book-slot"
              className="flex-1 rounded-lg border border-slate-600 bg-slate-800 px-4 py-2 text-center text-sm font-semibold text-slate-200 hover:bg-slate-700"
            >
              Back
            </Link>
            <button
              type="button"
              onClick={handlePayNow}
              disabled={isPaying || !isMethodValid}
              className="flex-1 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPaying ? 'Processing...' : 'Pay Now'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <p className="status-info">
            Payment successful. Reservation confirmed for slot {booking.selectedSlot} (
            {formatHHMM(booking.startTime)} - {formatHHMM(booking.endTime)}).
          </p>
          <div className="panel-glass space-y-1 p-4 text-sm text-slate-200">
            <p>
              Reservation ID: <span className="font-semibold text-white">{booking.reservationId ?? '—'}</span>
            </p>
            <p>
              Payment reference:{' '}
              <span className="font-mono text-xs text-slate-100 break-all">
                {booking.paymentReference ?? '—'}
              </span>
            </p>
            <Link to="/my-bookings" className="inline-block mt-2 text-emerald-400 hover:underline">
              View in My Bookings
            </Link>
          </div>
          <button
            type="button"
            onClick={handleDone}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      )}
    </section>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

function useQuery() {
  const { search } = useLocation();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export default function VerifyDisability() {
  const { user, authReady, refreshMe } = useAuth();
  const navigate = useNavigate();
  const query = useQuery();

  const next = query.get('next');
  const hasNext = Boolean(next);

  const [value, setValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!authReady) return;
    // If user was redirected here from booking flow (has `next`), continue.
    if (user?.disability_verified && hasNext) navigate(next, { replace: true });
  }, [authReady, user, hasNext, next, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const raw = String(value || '').trim();
    if (!raw) {
      setError('Enter a disability ID.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/verify-disability/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ disability_id: raw }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.detail || `Verification failed (${res.status})`);

      // Refresh auth/me so AuthContext updates `disability_verified`.
      await refreshMe();

      setSuccess('Verified. You can now book disability parking spots.');
      if (hasNext) navigate(next, { replace: true });
    } catch (err) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="panel mx-auto w-full max-w-md p-6">
      <h1 className="text-xl font-semibold text-white mb-1">Verify Disability</h1>
      <p className="text-sm text-slate-400 mb-5">
        Disability parking requires verification. Enter your ID to continue (demo verification).
      </p>

      {error && <p className="status-error mb-3">{error}</p>}
      {success && <p className="status-success mb-3">{success}</p>}
      {user?.disability_verified && (
        <p className="status-success mb-3">
          Verified. You have access to disability parking spots.
        </p>
      )}

      {!user?.disability_verified && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="disability-id" className="block text-sm font-medium text-slate-300 mb-1">
              Disability ID
            </label>
            <input
              id="disability-id"
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Enter any ID"
              className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
            />
          </div>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? 'Verifying…' : 'Verify'}
          </button>
        </form>
      )}
    </section>
  );
}


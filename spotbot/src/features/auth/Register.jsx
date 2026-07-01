import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import logo from '../../assets/logo.png';

export default function Register() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { register, user, authReady } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!authReady) return;
    if (!user) return;
    navigate(user.role === 'admin' ? '/admin' : '/ml', { replace: true });
  }, [authReady, user, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setLoading(true);
    const result = await register(email, password);
    setLoading(false);
    if (result.ok) {
      // After registering, land users on Smart Parking (ML) page.
      navigate('/ml', { replace: true });
    } else {
      setError(result.message || 'Registration failed.');
    }
  }

  return (
    <div className="panel mx-auto mt-12 max-w-sm p-6">
      <div className="mb-4 flex justify-center">
        <img
          src={logo}
          alt="SpotBot logo"
          className="h-16 w-16 rounded-xl border border-slate-700 bg-slate-900/70 p-2 object-contain"
        />
      </div>
      <h1 className="text-xl font-semibold text-white mb-1">Create account</h1>
      <p className="text-slate-400 text-sm mb-6">
        Register to use SpotBot. You will be signed in after registering.
      </p>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            className="status-error"
            role="alert"
          >
            {error}
          </div>
        )}
        <div>
          <label htmlFor="register-email" className="block text-sm font-medium text-slate-300 mb-1">
            Email
          </label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
            placeholder="you@example.com"
            required
          />
        </div>
        <div>
          <label htmlFor="register-password" className="block text-sm font-medium text-slate-300 mb-1">
            Password
          </label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
            placeholder="At least 6 characters"
            required
            minLength={6}
          />
        </div>
        <div>
          <label htmlFor="register-confirm" className="block text-sm font-medium text-slate-300 mb-1">
            Confirm password
          </label>
          <input
            id="register-confirm"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
            placeholder="••••••••"
            required
            minLength={6}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="btn-primary w-full"
        >
          {loading ? 'Creating account…' : 'Register'}
        </button>
      </form>
      <p className="mt-4 text-center text-slate-400 text-sm">
        Already have an account?{' '}
        <Link to="/login" className="text-emerald-400 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

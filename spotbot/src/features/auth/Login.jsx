import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import logo from '../../assets/logo.png';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login, user, authReady } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!authReady) return;
    if (!user) return;
    navigate(user.role === 'admin' ? '/admin' : '/ml', { replace: true });
  }, [authReady, user, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await login(email, password);
    setLoading(false);
    if (result.ok) {
      const role = result.user?.role;
      navigate(role === 'admin' ? '/admin' : '/ml', { replace: true });
    } else {
      setError(result.message || 'Login failed.');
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
      <h1 className="text-xl font-semibold text-white mb-1">Sign in</h1>
      <p className="text-slate-400 text-sm mb-6">
        Sign in to access SpotBot dashboards.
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
          <label htmlFor="login-email" className="block text-sm font-medium text-slate-300 mb-1">
            Email
          </label>
          <input
            id="login-email"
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
          <label htmlFor="login-password" className="block text-sm font-medium text-slate-300 mb-1">
            Password
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-transparent"
            placeholder="••••••••"
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="btn-primary w-full"
        >
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      <p className="mt-4 text-center text-slate-400 text-sm">
        Don&apos;t have an account?{' '}
        <Link to="/register" className="text-emerald-400 hover:underline">
          Register
        </Link>
      </p>
      <p className="mt-2 text-center text-slate-500 text-xs">
        Demo admin: admin@spotbot.com / admin123
      </p>
    </div>
  );
}

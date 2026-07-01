import { createContext, useContext, useState, useCallback, useEffect } from 'react';

const AUTH_STORAGE_KEY = 'spotbot_user';
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

function getStoredUser() {
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveUser(user) {
  if (user) sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
  else sessionStorage.removeItem(AUTH_STORAGE_KEY);
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // Never trust cached auth on initial load. We only show the app header
  // once the backend confirms a real authenticated session via /auth/me/.
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const login = useCallback((email, password) => {
    return (async () => {
      const trimmedEmail = (email || '').trim().toLowerCase();
      const trimmedPassword = password || '';

      try {
        const res = await fetch(`${API_BASE_URL}/auth/login/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: trimmedEmail, password: trimmedPassword }),
        });

        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, message: payload?.detail || 'Login failed.' };
        }

        const nextUser = {
          email: payload?.email,
          role: payload?.role,
          disability_verified: Boolean(payload?.disability_verified),
        };
        setUser(nextUser);
        saveUser(nextUser);
        return { ok: true, user: nextUser };
      } catch (err) {
        return { ok: false, message: err?.message || 'Login failed.' };
      }
    })();
  }, []);

  const logout = useCallback(() => {
    return (async () => {
      try {
        await fetch(`${API_BASE_URL}/auth/logout/`, {
          method: 'POST',
          credentials: 'include',
        });
      } catch {
        // Ignore network/logout errors.
      } finally {
        setUser(null);
        saveUser(null);
      }
    })();
  }, []);

  const register = useCallback((email, password) => {
    return (async () => {
      const trimmedEmail = (email || '').trim().toLowerCase();
      const trimmedPassword = password || '';

      if (!trimmedEmail || !trimmedPassword) {
        return { ok: false, message: 'Email and password are required.' };
      }

      try {
        const res = await fetch(`${API_BASE_URL}/auth/register/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: trimmedEmail, password: trimmedPassword }),
        });

        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, message: payload?.detail || 'Registration failed.' };
        }

        const nextUser = {
          email: payload?.email,
          role: payload?.role,
          disability_verified: Boolean(payload?.disability_verified),
        };
        setUser(nextUser);
        saveUser(nextUser);
        return { ok: true, user: nextUser };
      } catch (err) {
        return { ok: false, message: err?.message || 'Registration failed.' };
      }
    })();
  }, []);

  useEffect(() => {
    // Always start fresh on app boot so localhost opens at login page every time.
    setUser(null);
    saveUser(null);
    setAuthReady(true);
  }, []);

  const refreshMe = useCallback(() => {
    return (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/auth/me/`, {
          method: 'GET',
          credentials: 'include',
        });
        if (!res.ok) {
          setUser(null);
          saveUser(null);
          return { ok: false };
        }
        const payload = await res.json().catch(() => ({}));
        const nextUser = payload?.email
          ? {
              email: payload.email,
              role: payload.role,
              disability_verified: Boolean(payload?.disability_verified),
            }
          : null;
        setUser(nextUser);
        saveUser(nextUser);
        return { ok: true, user: nextUser };
      } catch {
        setUser(null);
        saveUser(null);
        return { ok: false };
      }
    })();
  }, []);

  const value = {
    user,
    authReady,
    login,
    logout,
    register,
    refreshMe,
    isAdmin: user?.role === 'admin',
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

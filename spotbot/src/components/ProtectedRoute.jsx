import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

/**
 * Protects routes so only logged-in users can access. Optionally admin-only.
 */
export default function ProtectedRoute({ children, adminOnly = false }) {
  const { user, isAdmin, authReady } = useAuth();
  const location = useLocation();

  // Avoid redirect flicker while we confirm backend session on reload.
  if (!authReady) return null;

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/ml" replace />;
  }

  return children;
}

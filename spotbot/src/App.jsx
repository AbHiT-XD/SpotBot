import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom';
import { useAuth, AuthProvider } from './contexts/AuthContext';
import { BookingProvider } from './contexts/BookingContext';
import ProtectedRoute from './components/ProtectedRoute';
import ParkingSlotGrid from './features/smart-parking/ParkingSlotGrid';
import HardwareDashboard from './features/hardware/HardwareDashboard';
import MLDashboard from './features/smart-parking/MLDashboard';
import Login from './features/auth/Login';
import Register from './features/auth/Register';
import VerifyDisability from './features/auth/VerifyDisability';
import AdminPage from './features/admin/AdminPage';
import DummyPaymentGateway from './features/booking/DummyPaymentGateway';
import MyBookings from './features/booking/MyBookings';
import ReservationDetail from './features/booking/ReservationDetail';
import logo from './assets/logo.png';

function HomeRedirect() {
  return <Navigate to="/login" replace />;
}

function AppNav() {
  const { user, authReady, logout, isAdmin } = useAuth();
  const navClass = (isActive) =>
    [
      'px-3.5 py-2 rounded-xl border text-sm font-medium transition-all',
      isActive
        ? 'bg-blue-600/90 border-blue-400 text-white shadow-lg'
        : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700',
    ].join(' ');

  // Hide the entire top dashboard/nav until auth is resolved and authenticated.
  if (!authReady || !user) return null;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <img
              src={logo}
              alt="SpotBot logo"
              className="h-8 w-8 rounded-md border border-slate-700 bg-slate-800 p-1 object-contain"
            />
            <h1 className="text-xl font-semibold tracking-tight text-white">
              SpotBot
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Navi Mumbai International Airport (NMIA) • Smart Parking
          </p>
        </div>
        <nav className="flex flex-wrap items-center gap-2">
          <>
            <NavLink to="/hardware" className={({ isActive }) => navClass(isActive)}>
              My Parking
            </NavLink>
            <NavLink to="/ml" className={({ isActive }) => navClass(isActive)}>
              Smart Parking
            </NavLink>
            <NavLink to="/verify-disability" className={({ isActive }) => navClass(isActive)}>
              Verify Disability
            </NavLink>
            <NavLink to="/my-bookings" className={({ isActive }) => navClass(isActive)}>
              My Bookings
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={({ isActive }) => navClass(isActive)}>
                Admin
              </NavLink>
            )}
            <span className="text-slate-500 mx-1">|</span>
            <button
              type="button"
              onClick={logout}
              className="rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Logout
            </button>
          </>
        </nav>
      </div>
    </header>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="app-shell">
        <AppNav />
        <main className="mx-auto w-full max-w-6xl px-4 py-8">
          <img
            src={logo}
            alt="SpotBot side logo"
            className="fixed right-6 top-24 hidden h-16 w-16 rounded-2xl border border-slate-700/80 bg-slate-800/70 p-2 object-contain shadow-lg lg:block"
          />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/verify-disability"
              element={
                <ProtectedRoute>
                  <VerifyDisability />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute adminOnly>
                  <AdminPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/hardware"
              element={
                <ProtectedRoute>
                  <HardwareDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/ml"
              element={
                <ProtectedRoute>
                  <MLDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/book-slot"
              element={
                <ProtectedRoute>
                  <ParkingSlotGrid />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payment"
              element={
                <ProtectedRoute>
                  <DummyPaymentGateway />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-bookings"
              element={
                <ProtectedRoute>
                  <MyBookings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-bookings/:id"
              element={
                <ProtectedRoute>
                  <ReservationDetail />
                </ProtectedRoute>
              }
            />
            <Route path="/" element={<HomeRedirect />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default function AppWithAuth() {
  return (
    <AuthProvider>
      <BookingProvider>
        <App />
      </BookingProvider>
    </AuthProvider>
  );
}

import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { ThemeProvider } from './context/ThemeContext';
import { queryClient } from './lib/queryClient';
import { ErrorBoundary } from './components/common';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';

const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Signup = lazy(() => import('./pages/Signup'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const SearchResults = lazy(() => import('./pages/SearchResults'));
const HostelDetails = lazy(() => import('./pages/HostelDetails'));
const Booking = lazy(() => import('./pages/Booking'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Profile = lazy(() => import('./pages/Profile'));
const Favorites = lazy(() => import('./pages/Favorites'));
const BookingHistory = lazy(() => import('./pages/BookingHistory'));
const OwnerDashboard = lazy(() => import('./pages/OwnerDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const Compare = lazy(() => import('./pages/Compare'));
const NotFound = lazy(() => import('./pages/NotFound'));

const RouteLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-surface-50 dark:bg-surface-950">
    <div className="flex flex-col items-center gap-3">
      <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin" />
      <span className="text-sm text-surface-500">Loading...</span>
    </div>
  </div>
);

/* Scroll to top on route change */
const ScrollToTop = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
};

/* Page transition wrapper */
const PageTransition = ({ children }) => (
  <motion.div
    initial={{ opacity: 0, y: 12 }}
    animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -12 }}
    transition={{ duration: 0.25, ease: 'easeOut' }}
  >
    {children}
  </motion.div>
);

const ProtectedRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoader />;
  return user ? children : <Navigate to="/login" />;
};

const AdminRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoader />;
  return user?.role === 'admin' ? children : <Navigate to="/dashboard" />;
};

const OwnerRoute = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return <RouteLoader />;
  const canAccess =
    user && ((user.role === 'owner' && user.ownerStatus === 'approved') || user.role === 'admin');
  return canAccess ? children : <Navigate to="/dashboard" />;
};

const AppLayout = ({ children, hideNav, hideFooter }) => (
  <>
    {!hideNav && <Navbar />}
    {children}
    {!hideFooter && <Footer />}
  </>
);

const AppRoutes = () => {
  const location = useLocation();

  return (
    <Suspense fallback={<RouteLoader />}>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          <Route path="/" element={<AppLayout><PageTransition><Home /></PageTransition></AppLayout>} />
          <Route path="/login" element={<PageTransition><Login /></PageTransition>} />
          <Route path="/signup" element={<PageTransition><Signup /></PageTransition>} />
          <Route path="/forgot-password" element={<PageTransition><ForgotPassword /></PageTransition>} />
          <Route path="/reset-password" element={<PageTransition><ResetPassword /></PageTransition>} />
          <Route path="/verify-email" element={<PageTransition><VerifyEmail /></PageTransition>} />
          <Route path="/search" element={<AppLayout><PageTransition><SearchResults /></PageTransition></AppLayout>} />
          <Route path="/hostel/:id" element={<AppLayout><PageTransition><HostelDetails /></PageTransition></AppLayout>} />
          <Route path="/compare" element={<AppLayout><PageTransition><Compare /></PageTransition></AppLayout>} />
          <Route path="/book/:id" element={<ProtectedRoute><AppLayout><PageTransition><Booking /></PageTransition></AppLayout></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute><AppLayout hideFooter><PageTransition><Dashboard /></PageTransition></AppLayout></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><AppLayout hideFooter><PageTransition><Profile /></PageTransition></AppLayout></ProtectedRoute>} />
          <Route path="/favorites" element={<ProtectedRoute><AppLayout><PageTransition><Favorites /></PageTransition></AppLayout></ProtectedRoute>} />
          <Route path="/bookings" element={<ProtectedRoute><AppLayout hideFooter><PageTransition><BookingHistory /></PageTransition></AppLayout></ProtectedRoute>} />
          <Route path="/owner" element={<OwnerRoute><AppLayout hideFooter><PageTransition><OwnerDashboard /></PageTransition></AppLayout></OwnerRoute>} />
          <Route path="/owner/*" element={<OwnerRoute><AppLayout hideFooter><PageTransition><OwnerDashboard /></PageTransition></AppLayout></OwnerRoute>} />
          <Route path="/admin" element={<AdminRoute><AppLayout hideFooter><PageTransition><AdminDashboard /></PageTransition></AppLayout></AdminRoute>} />
          <Route path="/admin/*" element={<AdminRoute><AppLayout hideFooter><PageTransition><AdminDashboard /></PageTransition></AppLayout></AdminRoute>} />
          <Route path="*" element={<AppLayout><PageTransition><NotFound /></PageTransition></AppLayout>} />
        </Routes>
      </AnimatePresence>
    </Suspense>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
        <ErrorBoundary>
          <Router>
            <ScrollToTop />
            <Toaster
              position="top-center"
              containerStyle={{ top: 72 }}
              toastOptions={{
                duration: 3000,
                style: {
                  background: '#0f172a',
                  color: '#f8fafc',
                  borderRadius: '12px',
                  padding: '10px 18px',
                  fontSize: '13px',
                  boxShadow: '0 10px 25px rgba(15,23,42,0.2)',
                },
                success: { iconTheme: { primary: '#10b981', secondary: '#fff' } },
                error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
              }}
            />
            <AppRoutes />
          </Router>
        </ErrorBoundary>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;

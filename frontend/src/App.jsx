import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';

const LandingPage = lazy(() => import('./pages/LandingPage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const EventGalleryPage = lazy(() => import('./pages/EventGalleryPage'));
const PhotographerDashboard = lazy(() => import('./pages/PhotographerDashboard'));
const PhotographerLoginPage = lazy(() => import('./pages/PhotographerLoginPage'));
const PhotographerChangePasswordPage = lazy(() => import('./pages/PhotographerChangePasswordPage'));
const PhotographerStatusPage = lazy(() => import('./pages/PhotographerStatusPage'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const AdminLoginPage = lazy(() => import('./pages/AdminLoginPage'));
const AccountSettingsPage = lazy(() => import('./pages/AccountSettingsPage'));
const UserDashboardPage = lazy(() => import('./pages/UserDashboardPage'));
const FaceScannerPage = lazy(() => import('./pages/FaceScannerPage'));
const MobileCameraPage = lazy(() => import('./pages/MobileCameraPage'));

function RouteLoader() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-[#FAF8F5] text-[#141413]">
          <Navbar />
          <Suspense fallback={<RouteLoader />}>
            <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/photographer/register" element={<Navigate to="/photographer/login" replace />} />
            <Route path="/photographer/login" element={<PhotographerLoginPage />} />
            <Route
              path="/photographer/change-password"
              element={
                <ProtectedRoute roles={['photographer']} allowPasswordChangePending>
                  <PhotographerChangePasswordPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/photographer/status"
              element={
                <ProtectedRoute roles={['photographer', 'admin']}>
                  <PhotographerStatusPage />
                </ProtectedRoute>
              }
            />
            <Route path="/admin/login" element={<AdminLoginPage mode="login" />} />
            <Route path="/admin/setup" element={<AdminLoginPage mode="setup" />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ForgotPasswordPage />} />
            <Route path="/face-scanner" element={<FaceScannerPage />} />
            <Route path="/mobile-camera" element={<MobileCameraPage />} />
            <Route path="/e/:slug/scan" element={<FaceScannerPage />} />
            <Route path="/e/:slug" element={<EventGalleryPage />} />
            <Route
              path="/studio"
              element={
                <ProtectedRoute roles={['photographer', 'admin']} requireApprovedPhotographer>
                  <PhotographerDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute roles={['admin']}>
                  <AdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <AccountSettingsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute roles={['guest', 'photographer', 'admin']}>
                  <UserDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          <Toaster
            position="bottom-right"
            toastOptions={{
              style: {
                background: '#141413',
                color: '#FAF8F5',
                borderRadius: '14px',
                fontSize: '13px',
              },
            }}
          />
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}

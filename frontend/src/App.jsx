import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import EventGalleryPage from './pages/EventGalleryPage';
import PhotographerDashboard from './pages/PhotographerDashboard';
import AdminDashboard from './pages/AdminDashboard';
import AccountSettingsPage from './pages/AccountSettingsPage';
import FaceScannerPage from './pages/FaceScannerPage';
import MobileCameraPage from './pages/MobileCameraPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-[#FAF8F5] text-[#141413]">
          <Navbar />
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/face-scanner" element={<FaceScannerPage />} />
            <Route path="/mobile-camera" element={<MobileCameraPage />} />
            <Route path="/e/:slug/scan" element={<FaceScannerPage />} />
            <Route path="/e/:slug" element={<EventGalleryPage />} />
            <Route
              path="/studio"
              element={
                <ProtectedRoute roles={['photographer', 'admin']}>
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
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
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

import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute({
  children,
  roles,
  requireApprovedPhotographer = false,
  allowPasswordChangePending = false,
}) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    const loginPath = location.pathname.startsWith('/admin')
      ? '/admin/login'
      : location.pathname.startsWith('/studio') || location.pathname.startsWith('/photographer')
      ? '/photographer/login'
      : '/auth';
    return <Navigate to={loginPath} state={{ from: location }} replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  if (
    user.role === 'photographer' &&
    user.mustChangePassword &&
    !allowPasswordChangePending
  ) {
    return <Navigate to="/photographer/change-password" replace />;
  }

  if (
    requireApprovedPhotographer &&
    user.role === 'photographer' &&
    user.approvalStatus &&
    user.approvalStatus !== 'approved'
  ) {
    return <Navigate to="/photographer/status" replace />;
  }

  return children;
}

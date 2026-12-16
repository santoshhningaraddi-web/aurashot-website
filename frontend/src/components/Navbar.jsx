import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Camera, Shield, LayoutDashboard, Settings, LogOut, Menu, X, Sparkles, ScanFace } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setOpen(false);
    navigate('/');
  };

  const navLinkClass = (path) =>
    `text-sm font-medium transition-colors ${
      location.pathname === path ? 'text-[#C9A24D]' : 'text-[#141413]/80 hover:text-[#141413]'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-[#141413]/10 bg-[#FAF8F5]/85 backdrop-blur-md no-print">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#141413] text-[#C9A24D] shadow-sm">
            <Camera className="h-5 w-5" />
          </div>
          <div>
            <span className="font-display text-xl font-semibold tracking-tight text-[#141413]">
              AuraShot
            </span>
            <span className="ml-2 hidden rounded-full bg-[#C9A24D]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#9A7424] sm:inline-block">
              Smart Delivery
            </span>
          </div>
        </Link>

        <nav className="hidden items-center gap-6 md:flex">
          <Link to="/" className={navLinkClass('/')}>
            Explore Events
          </Link>
          <Link to="/face-scanner" className={`${navLinkClass('/face-scanner')} flex items-center gap-1.5`}>
            <ScanFace className="h-4 w-4 text-[#C9A24D]" />
            Find My Photos
          </Link>
          {user && user.role === 'guest' && (
            <Link to="/dashboard" className={`${navLinkClass('/dashboard')} flex items-center gap-1.5`}>
              <LayoutDashboard className="h-4 w-4 text-[#C9A24D]" />
              My Dashboard
            </Link>
          )}
          {user && user.role === 'photographer' && user.mustChangePassword && (
            <Link
              to="/photographer/change-password"
              className={`${navLinkClass('/photographer/change-password')} flex items-center gap-1.5`}
            >
              <LayoutDashboard className="h-4 w-4 text-[#C9A24D]" />
              Set Password
            </Link>
          )}
          {user &&
            user.role === 'photographer' &&
            !user.mustChangePassword &&
            user.approvalStatus !== 'approved' && (
              <Link
                to="/photographer/status"
                className={`${navLinkClass('/photographer/status')} flex items-center gap-1.5`}
              >
                <LayoutDashboard className="h-4 w-4 text-[#C9A24D]" />
                Application Status
              </Link>
            )}
          {user &&
            (user.role === 'admin' ||
              (user.role === 'photographer' &&
                !user.mustChangePassword &&
                user.approvalStatus === 'approved')) && (
              <Link to="/studio" className={`${navLinkClass('/studio')} flex items-center gap-1.5`}>
                <LayoutDashboard className="h-4 w-4" />
                Photographer Studio
              </Link>
            )}
          {user && user.role === 'admin' && (
            <Link to="/admin" className={`${navLinkClass('/admin')} flex items-center gap-1.5`}>
              <Shield className="h-4 w-4" />
              Admin Console
            </Link>
          )}
          {user && (
            <Link to="/settings" className={`${navLinkClass('/settings')} flex items-center gap-1.5`}>
              <Settings className="h-4 w-4" />
              Settings
            </Link>
          )}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {user ? (
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-xs font-semibold text-[#141413]">{user.name}</p>
                <p className="text-[11px] uppercase tracking-wider text-[#C9A24D] font-semibold">
                  {user.role}
                </p>
              </div>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 px-3 py-2 text-xs font-semibold text-[#141413] transition hover:bg-[#141413] hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/photographer/login"
                className="rounded-xl px-3 py-2 text-xs font-semibold text-[#141413]/80 transition hover:bg-[#141413]/5 hover:text-[#141413]"
              >
                Photographer
              </Link>
              <Link
                to="/admin/login"
                className="rounded-xl px-3 py-2 text-xs font-semibold text-[#141413]/80 transition hover:bg-[#141413]/5 hover:text-[#141413]"
              >
                Admin
              </Link>
              <Link
                to="/auth"
                className="rounded-xl px-3.5 py-2 text-sm font-semibold text-[#141413] transition hover:bg-[#141413]/5"
              >
                Sign In
              </Link>
              <Link
                to="/auth?mode=register"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2 text-sm font-semibold text-[#FAF8F5] shadow-sm transition hover:bg-[#2A2926]"
              >
                <Sparkles className="h-4 w-4 text-[#C9A24D]" />
                Get Started
              </Link>
            </div>
          )}
        </div>

        <button
          onClick={() => setOpen(!open)}
          className="rounded-lg p-2 text-[#141413] md:hidden"
          aria-label="Toggle Menu"
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {open && (
        <div className="border-t border-[#141413]/10 bg-[#FAF8F5] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            <Link to="/" onClick={() => setOpen(false)} className={navLinkClass('/')}>
              Explore Events
            </Link>
            <Link to="/face-scanner" onClick={() => setOpen(false)} className={navLinkClass('/face-scanner')}>
              Find My Photos (AI Scanner)
            </Link>
            {user && user.role === 'guest' && (
              <Link to="/dashboard" onClick={() => setOpen(false)} className={navLinkClass('/dashboard')}>
                My Guest Dashboard
              </Link>
            )}
            {user && user.role === 'photographer' && user.mustChangePassword && (
              <Link
                to="/photographer/change-password"
                onClick={() => setOpen(false)}
                className={navLinkClass('/photographer/change-password')}
              >
                Set Password
              </Link>
            )}
            {user &&
              user.role === 'photographer' &&
              !user.mustChangePassword &&
              user.approvalStatus !== 'approved' && (
                <Link
                  to="/photographer/status"
                  onClick={() => setOpen(false)}
                  className={navLinkClass('/photographer/status')}
                >
                  Application Status
                </Link>
              )}
            {user &&
              (user.role === 'admin' ||
                (user.role === 'photographer' &&
                  !user.mustChangePassword &&
                  user.approvalStatus === 'approved')) && (
                <Link to="/studio" onClick={() => setOpen(false)} className={navLinkClass('/studio')}>
                  Photographer Studio
                </Link>
              )}
            {user && user.role === 'admin' && (
              <Link to="/admin" onClick={() => setOpen(false)} className={navLinkClass('/admin')}>
                Admin Console
              </Link>
            )}
            {user && (
              <Link to="/settings" onClick={() => setOpen(false)} className={navLinkClass('/settings')}>
                Account Settings
              </Link>
            )}
            {user ? (
              <button
                onClick={handleLogout}
                className="mt-2 rounded-xl bg-[#141413] px-4 py-2.5 text-sm font-semibold text-white"
              >
                Sign Out ({user.name})
              </button>
            ) : (
              <div className="mt-2 flex flex-col gap-2">
                <Link
                  to="/auth"
                  onClick={() => setOpen(false)}
                  className="rounded-xl bg-[#141413] px-4 py-2.5 text-center text-sm font-semibold text-white"
                >
                  Guest Sign In / Register
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/photographer/login"
                    onClick={() => setOpen(false)}
                    className="rounded-xl border border-[#141413]/15 bg-white px-3 py-2 text-center text-xs font-semibold text-[#141413]"
                  >
                    Photographer Portal
                  </Link>
                  <Link
                    to="/admin/login"
                    onClick={() => setOpen(false)}
                    className="rounded-xl border border-[#141413]/15 bg-white px-3 py-2 text-center text-xs font-semibold text-[#141413]"
                  >
                    Admin Login
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, KeyRound, AlertCircle, Eye, EyeOff, ArrowRight, LogOut } from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function PhotographerChangePasswordPage() {
  const navigate = useNavigate();
  const { user, changePasswordAndRefresh, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (user && user.role === 'photographer' && !user.mustChangePassword) {
      navigate('/studio', { replace: true });
    }
  }, [user, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (newPassword.length < 6) {
      setErrorMsg('New permanent password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }
    if (currentPassword === newPassword) {
      setErrorMsg('Your permanent password must be different from your temporary password.');
      return;
    }

    try {
      setSubmitting(true);
      await changePasswordAndRefresh({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      toast.success('Permanent password saved! Opening Photographer Studio.');
      navigate('/studio', { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not update password');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-70px)] items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            <KeyRound className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            First-Login Security Requirement
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#141413]">
            Set Permanent Password
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            Your single-use temporary password was verified for{' '}
            <span className="font-mono font-bold text-[#141413]">
              {user?.photographerId || user?.name}
            </span>
            . Set a new private password to unlock Photographer Studio.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Dashboard access remains locked until your temporary password is replaced.
            </span>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141413]">
              Temporary Password <span className="text-red-600">*</span>
            </label>
            <div className="relative">
              <input
                type={showPasswords ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter the temporary password you used"
                className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="absolute right-3 top-2.5 text-[#6D6A64]"
                aria-label="Toggle passwords visibility"
              >
                {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141413]">
              New Permanent Password <span className="text-red-600">*</span>
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141413]">
              Confirm Permanent Password <span className="text-red-600">*</span>
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter permanent password"
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
          >
            {submitting ? 'Updating Password...' : 'Save Password & Enter Studio'}
            <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
          </button>

          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/photographer/login', { replace: true });
            }}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-[#6D6A64] hover:text-[#141413]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </form>
      </div>
    </div>
  );
}

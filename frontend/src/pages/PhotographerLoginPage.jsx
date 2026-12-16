import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Camera, KeyRound, AlertCircle, ArrowRight, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function PhotographerLoginPage() {
  const navigate = useNavigate();
  const { user, photographerLogin } = useAuth();

  const [photographerId, setPhotographerId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (user?.role === 'photographer') {
      if (user.mustChangePassword) {
        navigate('/photographer/change-password', { replace: true });
      } else {
        navigate('/studio', { replace: true });
      }
    }
  }, [user, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const cleanId = photographerId.trim().toUpperCase();
    if (!cleanId || cleanId.includes('@')) {
      const msg = 'Enter your Admin-issued Photographer ID (e.g. AS-PH-482910).';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    try {
      setSubmitting(true);
      const data = await photographerLogin(cleanId, password);
      if (data.mustChangePassword || data.user?.mustChangePassword) {
        toast('Temporary password verified. Please set your permanent password.');
        navigate('/photographer/change-password', { replace: true });
      } else {
        toast.success(`Welcome back, ${data.user.name}!`);
        navigate('/studio', { replace: true });
      }
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Photographer sign-in failed');
      setFormError(msg);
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
            <Camera className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            AuraShot Photographer Portal
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#141413]">
            Photographer Sign In
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            Sign in using the Photographer ID and temporary or permanent password issued by your administrator.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{formError}</span>
            </div>
          )}

          <div className="rounded-xl border border-[#141413]/10 bg-[#FAF8F5] px-3.5 py-2.5 text-[11px] text-[#6D6A64]">
            <div className="flex items-center gap-1.5 font-semibold text-[#141413]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#C9A24D]" />
              Admin-Managed Studio Accounts
            </div>
            <p className="mt-0.5">
              Public photographer sign-up is disabled. On first login, your single-use temporary password will prompt a required password update.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141413]">
              Photographer ID <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={photographerId}
              onChange={(e) => setPhotographerId(e.target.value.toUpperCase())}
              placeholder="AS-PH-482910"
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-sm uppercase outline-none focus:border-[#C9A24D]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141413]">
              Password / Temporary Password <span className="text-red-600">*</span>
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#6D6A64]" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-10 pr-10 text-sm outline-none focus:border-[#C9A24D]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-2.5 text-[#6D6A64]"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-1.5 flex justify-end">
              <Link
                to="/forgot-password"
                className="text-xs font-semibold text-[#A37F33] transition hover:text-[#141413] hover:underline"
              >
                Forgot Password?
              </Link>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
          >
            {submitting ? 'Verifying Credentials...' : 'Sign In with Photographer ID'}
            <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
          </button>

          <div className="border-t border-[#141413]/10 pt-4 text-center text-[11px] text-[#6D6A64]">
            Need a Photographer ID or temporary password reset? Contact your AuraShot Administrator or{' '}
            <Link to="/auth" className="font-semibold text-[#141413] underline">
              Event Guest Sign In
            </Link>
            .
          </div>
        </form>
      </div>
    </div>
  );
}

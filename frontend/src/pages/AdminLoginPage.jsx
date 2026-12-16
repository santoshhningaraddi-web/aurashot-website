import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Shield,
  Lock,
  Mail,
  Smartphone,
  KeyRound,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

export default function AdminLoginPage({ mode: initialMode = 'login' }) {
  const navigate = useNavigate();
  const {
    user,
    getAdminSetupStatus,
    requestAdminSetupOtp,
    resendAdminSetupOtp,
    verifyAdminSetupOtp,
    adminLogin,
    requestLoginOtp,
    resendLoginOtp,
    verifyLoginOtp,
    getOtpStatus,
  } = useAuth();

  const isSetupRoute = initialMode === 'setup';
  const [setupStatus, setSetupStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Login state
  const [loginMethod, setLoginMethod] = useState('password'); // 'password' | 'email_otp' | 'sms_otp'
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [otpError, setOtpError] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState(null);

  // Setup state
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupCountryCode, setSetupCountryCode] = useState('+91');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);
  const [setupOtpChallenge, setSetupOtpChallenge] = useState(null);
  const [setupOtpError, setSetupOtpError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [formError, setFormError] = useState('');

  const loadMeta = useCallback(async () => {
    try {
      setLoadingStatus(true);
      const [statusData, otpData] = await Promise.all([
        getAdminSetupStatus(),
        getOtpStatus().catch(() => null),
      ]);
      setSetupStatus(statusData);
      if (otpData) setDeliveryStatus(otpData);
    } catch {
      setSetupStatus({ hasAdmin: true, setupAvailable: false });
    } finally {
      setLoadingStatus(false);
    }
  }, [getAdminSetupStatus, getOtpStatus]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    if (user?.role === 'admin') {
      navigate('/admin', { replace: true });
    }
  }, [user, navigate]);

  const handleSetupSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSetupOtpError('');

    const phoneCheck = normalizeMobileInput(setupPhone, setupCountryCode);
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.error);
      toast.error(phoneCheck.error);
      return;
    }

    if (setupPassword.length < 8) {
      const msg = 'Admin password must be at least 8 characters.';
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      const msg = 'Passwords do not match.';
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (!setupKey.trim()) {
      const msg = 'Website Owner Setup Key is required.';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    try {
      setSubmitting(true);
      const challenge = await requestAdminSetupOtp({
        name: setupName.trim(),
        email: setupEmail.trim(),
        phone: phoneCheck.normalized,
        countryCode: setupCountryCode === 'CUSTOM' ? '' : setupCountryCode,
        password: setupPassword,
        confirmPassword: setupConfirmPassword,
        setupKey: setupKey.trim(),
      });
      setSetupOtpChallenge(challenge);
      toast.success(challenge.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Admin setup failed');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySetupOtp = async (otpCode) => {
    if (!setupOtpChallenge?.challengeId) return;
    setSetupOtpError('');
    try {
      setSubmitting(true);
      const created = await verifyAdminSetupOtp({
        challengeId: setupOtpChallenge.challengeId,
        otp: otpCode,
      });
      toast.success(`Email verified & Admin initialized! Welcome, ${created.name}!`);
      navigate('/admin', { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Admin Email OTP verification failed');
      setSetupOtpError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendSetupOtp = async () => {
    if (!setupOtpChallenge?.challengeId) return;
    setSetupOtpError('');
    try {
      setResending(true);
      const updated = await resendAdminSetupOtp(setupOtpChallenge.challengeId);
      setSetupOtpChallenge({ ...updated, purpose: 'admin_setup' });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend Admin Email OTP yet');
      setSetupOtpError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setOtpError('');

    try {
      setSubmitting(true);
      if (loginMethod === 'password') {
        const logged = await adminLogin(identifier.trim(), password);
        toast.success(`Welcome back, ${logged.name}!`);
        navigate('/admin', { replace: true });
        return;
      }

      if (loginMethod === 'email_otp') {
        const challenge = await requestLoginOtp({
          channel: 'email',
          email: identifier.trim(),
          portal: 'admin',
        });
        setOtpChallenge(challenge);
        toast.success(challenge.message);
        return;
      }

      const phoneCheck = normalizeMobileInput(phoneInput, countryCode);
      if (!phoneCheck.valid) {
        setFormError(phoneCheck.error);
        toast.error(phoneCheck.error);
        return;
      }
      const challenge = await requestLoginOtp({
        channel: 'sms',
        phone: phoneCheck.normalized,
        countryCode: countryCode === 'CUSTOM' ? '' : countryCode,
        portal: 'admin',
      });
      setOtpChallenge(challenge);
      toast.success(challenge.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Admin authentication failed');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (otpCode) => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');
    try {
      setSubmitting(true);
      const logged = await verifyLoginOtp({
        challengeId: otpChallenge.challengeId,
        otp: otpCode,
      });
      toast.success(`Welcome back, ${logged.name}!`);
      navigate('/admin', { replace: true });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'OTP verification failed');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');
    try {
      setResending(true);
      const updated = await resendLoginOtp(otpChallenge.challengeId);
      setOtpChallenge({ ...updated, purpose: 'login' });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  const activeChannel =
    loginMethod === 'email_otp' ? 'email' : loginMethod === 'sms_otp' ? 'sms' : null;
  const selfManagedActive =
    activeChannel &&
    deliveryStatus &&
    (activeChannel === 'email'
      ? deliveryStatus.emailSelfManagedActive ?? deliveryStatus.selfManagedDevActive
      : deliveryStatus.smsSelfManagedActive ??
        (deliveryStatus.selfManagedDevActive && !deliveryStatus.smsLiveConfigured));

  return (
    <div className="flex min-h-[calc(100vh-70px)] items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            <Shield className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            Platform Administration
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#141413] sm:text-3xl">
            {isSetupRoute
              ? setupOtpChallenge
                ? 'Verify Admin Email OTP'
                : 'First Admin Secure Setup'
              : otpChallenge
              ? 'Verify Admin OTP'
              : 'Administrator Sign In'}
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            {isSetupRoute
              ? setupOtpChallenge
                ? 'Confirm ownership of your administrator email address via 6-digit OTP'
                : 'One-time owner-authorized setup for the primary AuraShot administrator'
              : 'Restricted access with role-based control and photographer review governance'}
          </p>
        </div>

        {loadingStatus ? (
          <div className="mt-8 flex justify-center py-6">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
          </div>
        ) : isSetupRoute ? (
          setupStatus?.hasAdmin ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] p-5 text-center">
                <Lock className="mx-auto h-7 w-7 text-[#C9A24D]" />
                <h2 className="mt-2 font-display text-lg font-bold text-[#141413]">
                  Initial Setup Already Completed
                </h2>
                <p className="mt-1 text-xs text-[#6D6A64]">
                  An administrator account already exists in the database. Public admin registration is permanently locked for security. Existing administrators can add team admins inside the Admin Console.
                </p>
              </div>
              <Link
                to="/admin/login"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926]"
              >
                Go to Admin Sign In
                <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
              </Link>
            </div>
          ) : setupOtpChallenge ? (
            <div className="mt-6">
              <OtpVerificationPanel
                challenge={setupOtpChallenge}
                onVerify={handleVerifySetupOtp}
                onResend={handleResendSetupOtp}
                onBack={() => {
                  setSetupOtpChallenge(null);
                  setSetupOtpError('');
                }}
                submitting={submitting}
                resending={resending}
                errorMsg={setupOtpError}
                submitLabel="Verify Email & Create Admin"
              />
            </div>
          ) : (
            <form onSubmit={handleSetupSubmit} className="mt-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Admin Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder="Vikram Mehta"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Email Address <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder="admin@aurashot.in"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Mobile Number <span className="text-red-600">*</span>
                </label>
                <PhoneCountryInput
                  countryCode={setupCountryCode}
                  onCountryCodeChange={setSetupCountryCode}
                  value={setupPhone}
                  onChange={setSetupPhone}
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSetupPassword((v) => !v)}
                    className="absolute right-3 top-2.5 text-[#6D6A64]"
                  >
                    {showSetupPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Confirm Password <span className="text-red-600">*</span>
                </label>
                <input
                  type={showSetupPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  placeholder="Re-enter admin password"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Website Owner Setup Key <span className="text-red-600">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={setupKey}
                  onChange={(e) => setSetupKey(e.target.value)}
                  placeholder="Enter ADMIN_SETUP_KEY or boot-time Owner Token"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
                <p className="mt-1 text-[11px] text-[#6D6A64]">
                  Enter your server <code className="font-mono">ADMIN_SETUP_KEY</code> or the single-use{' '}
                  <code className="font-mono">OWNER-...</code> authorization token printed in the backend terminal on startup. An Email OTP will be sent to verify your address.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
                {submitting ? 'Sending Email OTP...' : 'Send Email OTP & Continue'}
                <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
              </button>
            </form>
          )
        ) : otpChallenge ? (
          <div className="mt-6">
            <OtpVerificationPanel
              challenge={otpChallenge}
              onVerify={handleVerifyOtp}
              onResend={handleResendOtp}
              onBack={() => {
                setOtpChallenge(null);
                setOtpError('');
              }}
              submitting={submitting}
              resending={resending}
              errorMsg={otpError}
              submitLabel="Verify & Open Admin Console"
            />
          </div>
        ) : (
          <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
            {!setupStatus?.hasAdmin && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                <p className="font-bold">Initial Admin Setup Required</p>
                <p className="mt-1 text-[11px] text-amber-900">
                  No administrator account exists in the database yet. Create your first authorized Admin account before signing in.
                </p>
                <Link
                  to="/admin/setup"
                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-3.5 py-2 text-[11px] font-bold text-[#E6CC8F] hover:bg-[#2A2926]"
                >
                  Create First Admin Account
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}

            {user && user.role !== 'admin' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] text-amber-900">
                You are currently signed in as <strong>{user.name}</strong> ({user.role}), which does not have Administrator privileges.
              </div>
            )}

            {formError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#141413]">
                Admin Verification Method
              </label>
              <div className="grid grid-cols-1 gap-1.5 min-[360px]:grid-cols-3">
                <button
                  type="button"
                  onClick={() => {
                    setLoginMethod('password');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-bold transition ${
                    loginMethod === 'password'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginMethod('email_otp');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-bold transition ${
                    loginMethod === 'email_otp'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Email OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginMethod('sms_otp');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-bold transition ${
                    loginMethod === 'sms_otp'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  SMS OTP
                </button>
              </div>
            </div>

            {selfManagedActive && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Self-managed dev mode active: generated OTPs appear in your backend terminal.
              </div>
            )}

            {loginMethod !== 'sms_otp' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  {loginMethod === 'password'
                    ? 'Admin Email or Mobile Number'
                    : 'Admin Email Address'}
                </label>
                <input
                  type={loginMethod === 'password' ? 'text' : 'email'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={
                    loginMethod === 'password'
                      ? 'admin@aurashot.in or +919876543210'
                      : 'admin@aurashot.in'
                  }
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Admin Mobile Number
                </label>
                <PhoneCountryInput
                  countryCode={countryCode}
                  onCountryCodeChange={setCountryCode}
                  value={phoneInput}
                  onChange={setPhoneInput}
                  required
                />
              </div>
            )}

            {loginMethod === 'password' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-2.5 text-[#6D6A64]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-1.5 flex justify-end">
                  <Link
                    to="/forgot-password"
                    state={{ email: identifier.includes('@') ? identifier.trim() : '' }}
                    className="text-xs font-semibold text-[#A37F33] transition hover:text-[#141413] hover:underline"
                  >
                    Forgot Password?
                  </Link>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
            >
              <Shield className="h-4 w-4 text-[#C9A24D]" />
              {submitting
                ? 'Authenticating...'
                : loginMethod === 'password'
                ? 'Sign In to Admin Console'
                : loginMethod === 'email_otp'
                ? 'Send Email OTP'
                : 'Send Mobile SMS OTP'}
              <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
            </button>

            <div className="border-t border-[#141413]/10 pt-4 text-center text-[11px] text-[#6D6A64]">
              Admin accounts cannot be created publicly.{' '}
              <Link to="/admin/setup" className="font-semibold text-[#141413] underline">
                First-time setup info
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

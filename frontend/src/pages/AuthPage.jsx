import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import {
  Camera,
  Sparkles,
  ArrowRight,
  Mail,
  Smartphone,
  ShieldCheck,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

export default function AuthPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlMode = searchParams.get('mode') === 'register' ? 'register' : 'login';
  const [mode, setMode] = useState(urlMode);
  const [loginMethod, setLoginMethod] = useState('email_otp'); // 'email_otp' | 'sms_otp' | 'password'
  const [role, setRole] = useState('guest');
  const [channel, setChannel] = useState('email'); // 'email' | 'sms'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [studioName, setStudioName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [formError, setFormError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [deliveryStatus, setDeliveryStatus] = useState(null);
  const [backendOffline, setBackendOffline] = useState(false);

  const {
    login,
    requestRegistrationOtp,
    resendRegistrationOtp,
    verifyRegistrationOtp,
    requestLoginOtp,
    resendLoginOtp,
    verifyLoginOtp,
    getOtpStatus,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || null;

  const checkBackendStatus = useCallback(() => {
    getOtpStatus()
      .then((data) => {
        setDeliveryStatus(data);
        setBackendOffline(false);
      })
      .catch((err) => {
        const status = err?.response?.status;
        if (!err?.response || err?.code === 'ERR_NETWORK' || (status >= 502 && status <= 504)) {
          setBackendOffline(true);
        }
      });
  }, [getOtpStatus]);

  useEffect(() => {
    checkBackendStatus();
  }, [checkBackendStatus]);

  useEffect(() => {
    setMode(urlMode);
    setFormError('');
    setOtpError('');
    setOtpChallenge(null);
  }, [urlMode]);

  const navigateByRole = (u) => {
    if (redirectTo) return navigate(redirectTo, { replace: true });
    if (u.role === 'admin') return navigate('/admin', { replace: true });
    if (u.role === 'photographer') return navigate('/studio', { replace: true });
    return navigate('/', { replace: true });
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setFormError('');
    setOtpError('');
    setOtpChallenge(null);
    setSearchParams(nextMode === 'register' ? { mode: 'register' } : {}, { replace: true });
  };

  const activeOtpChannel =
    mode === 'register'
      ? channel
      : loginMethod === 'email_otp'
      ? 'email'
      : loginMethod === 'sms_otp'
      ? 'sms'
      : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setOtpError('');

    try {
      setSubmitting(true);

      if (mode === 'login') {
        if (loginMethod === 'password') {
          const user = await login(email, password);
          toast.success(`Welcome back, ${user.name}!`);
          navigateByRole(user);
          return;
        }

        if (loginMethod === 'email_otp') {
          const challenge = await requestLoginOtp({
            channel: 'email',
            email,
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
        });
        setOtpChallenge(challenge);
        toast.success(challenge.message);
        return;
      }

      // Register mode
      let normalizedPhone = '';
      if (channel === 'sms' || phoneInput.trim().length > 0) {
        const check = normalizeMobileInput(phoneInput, countryCode);
        if (!check.valid) {
          setFormError(check.error);
          toast.error(check.error);
          return;
        }
        normalizedPhone = check.normalized;
      }

      const challenge = await requestRegistrationOtp({
        name,
        email,
        phone: normalizedPhone,
        countryCode: countryCode === 'CUSTOM' ? '' : countryCode,
        password,
        role,
        studioName,
        channel,
      });
      setOtpChallenge(challenge);
      setBackendOffline(false);
      toast.success(challenge.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Authentication failed');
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
      const isLoginChallenge = otpChallenge.purpose === 'login';
      const user = isLoginChallenge
        ? await verifyLoginOtp({ challengeId: otpChallenge.challengeId, otp: otpCode })
        : await verifyRegistrationOtp({ challengeId: otpChallenge.challengeId, otp: otpCode });
      setBackendOffline(false);
      toast.success(
        isLoginChallenge
          ? `Welcome back, ${user.name}!`
          : `Account verified & created! Welcome, ${user.name}!`
      );
      navigateByRole(user);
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
      const updated =
        otpChallenge.purpose === 'login'
          ? await resendLoginOtp(otpChallenge.challengeId)
          : await resendRegistrationOtp(otpChallenge.challengeId);
      setOtpChallenge({
        ...updated,
        purpose: updated.purpose || otpChallenge.purpose,
      });
      setBackendOffline(false);
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  const quickDemoLogin = async (demoEmail, demoPassword) => {
    setFormError('');
    try {
      setSubmitting(true);
      const user = await login(demoEmail, demoPassword);
      setBackendOffline(false);
      toast.success(`Signed in as ${user.name} (${user.role})`);
      navigateByRole(user);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Demo sign-in failed');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedChannelUnconfigured =
    activeOtpChannel &&
    deliveryStatus &&
    ((activeOtpChannel === 'email' && !deliveryStatus.emailConfigured) ||
      (activeOtpChannel === 'sms' && !deliveryStatus.smsConfigured));

  const selectedChannelSelfManagedDev =
    activeOtpChannel &&
    deliveryStatus &&
    (activeOtpChannel === 'email'
      ? deliveryStatus.emailSelfManagedActive ?? deliveryStatus.selfManagedDevActive
      : deliveryStatus.smsSelfManagedActive ??
        (deliveryStatus.selfManagedDevActive && !deliveryStatus.smsLiveConfigured));

  const internationalSmsNote =
    activeOtpChannel === 'sms' &&
    countryCode !== '+91' &&
    deliveryStatus &&
    !deliveryStatus.supportsInternationalSms;

  return (
    <div className="flex min-h-[calc(100vh-70px)] items-center justify-center px-4 py-10 sm:py-12">
      <div className="w-full max-w-md rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            <Camera className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-3xl font-bold text-[#141413]">
            {otpChallenge
              ? 'Verify Your OTP'
              : mode === 'login'
              ? 'Welcome Back'
              : 'Create Verified Account'}
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            {otpChallenge
              ? 'Enter the 6-digit verification code to continue'
              : mode === 'login'
              ? 'Sign in with Email OTP, Mobile SMS OTP, or Password'
              : 'Verify via Email OTP or Mobile SMS OTP (any country code)'}
          </p>
        </div>

        <div className="mt-6 grid grid-cols-2 rounded-2xl bg-stone p-1">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              mode === 'login' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              mode === 'register' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'
            }`}
          >
            Register (OTP)
          </button>
        </div>

        {backendOffline && (
          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>Backend API (port 5000) is offline or restarting. Start the backend server to sign in.</span>
            </div>
            <button
              type="button"
              onClick={checkBackendStatus}
              className="shrink-0 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {otpChallenge ? (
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
              submitLabel={
                otpChallenge.purpose === 'login' ? 'Verify & Sign In' : 'Verify & Create Account'
              }
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {formError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            {mode === 'login' ? (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#141413]">
                  Sign-In Verification Method
                </label>
                <div className="grid grid-cols-3 gap-1.5">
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
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141413]">
                    Account Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'guest', label: 'Event Guest' },
                      { id: 'photographer', label: 'Photographer' },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.id}
                        onClick={() => setRole(opt.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          role === opt.id
                            ? 'border-[#C9A24D] bg-[#C9A24D]/15 text-[#141413]'
                            : 'border-[#141413]/15 text-[#6D6A64]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141413]">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Riya Kapoor"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>

                {role === 'photographer' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#141413]">
                      Studio / Brand Name
                    </label>
                    <input
                      type="text"
                      value={studioName}
                      onChange={(e) => setStudioName(e.target.value)}
                      placeholder="Lumiere Royal Studios"
                      className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#141413]">
                    OTP Verification Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setChannel('email');
                        setFormError('');
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                        channel === 'email'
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
                        setChannel('sms');
                        setFormError('');
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                        channel === 'sms'
                          ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                          : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      Mobile SMS OTP
                    </button>
                  </div>
                </div>
              </>
            )}

            {selectedChannelUnconfigured && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                No live {activeOtpChannel === 'email' ? 'email' : 'SMS'} delivery provider is
                configured on the backend.
              </div>
            )}

            {selectedChannelSelfManagedDev && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Self-managed dev mode active: generated OTPs are printed in your local backend
                terminal (no external email or SMS is sent).
              </div>
            )}

            {internationalSmsNote && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                International SMS delivery outside +91 requires a configured international SMS
                provider.
              </div>
            )}

            {/* Email Input */}
            {(mode === 'login' ? loginMethod !== 'sms_otp' : true) && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  {mode === 'login' && loginMethod === 'password'
                    ? 'Email Address or Mobile (+91 / International)'
                    : 'Email Address'}{' '}
                  {mode === 'register' && channel === 'sms' ? (
                    <span className="font-normal text-[#6D6A64]">(optional)</span>
                  ) : (
                    <span className="text-red-600">*</span>
                  )}
                </label>
                <input
                  type={mode === 'login' && loginMethod === 'password' ? 'text' : 'email'}
                  required={mode === 'login' ? loginMethod !== 'sms_otp' : channel === 'email'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'login' && loginMethod === 'password'
                      ? 'you@example.com or +919876543210'
                      : 'you@example.com'
                  }
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>
            )}

            {/* Mobile Input with Country Code Selector */}
            {(mode === 'register' || loginMethod === 'sms_otp') && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Mobile Number with Country Code{' '}
                  {(mode === 'login' && loginMethod === 'sms_otp') || channel === 'sms' ? (
                    <span className="text-red-600">*</span>
                  ) : (
                    <span className="font-normal text-[#6D6A64]">(optional)</span>
                  )}
                </label>
                <PhoneCountryInput
                  countryCode={countryCode}
                  onCountryCodeChange={setCountryCode}
                  value={phoneInput}
                  onChange={setPhoneInput}
                  required={(mode === 'login' && loginMethod === 'sms_otp') || channel === 'sms'}
                />
                <p className="mt-1 text-[11px] text-[#6D6A64]">
                  Supports +91 India (10 digits) and international country codes (+1, +44, +971, etc.).
                </p>
              </div>
            )}

            {/* Password Input (required for password login, optional for OTP registration) */}
            {(mode === 'register' || loginMethod === 'password') && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Password{' '}
                  {mode === 'register' && (
                    <span className="font-normal text-[#6D6A64]">(optional for OTP accounts)</span>
                  )}
                </label>
                <input
                  type="password"
                  required={mode === 'login' && loginMethod === 'password'}
                  minLength={password ? 6 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
            >
              {(mode === 'register' || loginMethod !== 'password') && (
                <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
              )}
              {submitting
                ? mode === 'login' && loginMethod === 'password'
                  ? 'Signing in...'
                  : 'Sending 6-Digit OTP...'
                : mode === 'login'
                ? loginMethod === 'password'
                  ? 'Sign In'
                  : loginMethod === 'email_otp'
                  ? 'Send Email OTP'
                  : 'Send Mobile SMS OTP'
                : channel === 'email'
                ? 'Send Email OTP'
                : 'Send Mobile SMS OTP'}
              <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
            </button>
          </form>
        )}

        {/* Demo Quick Access */}
        <div className="mt-7 border-t border-[#141413]/10 pt-5">
          <p className="mb-2.5 flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#6D6A64]">
            <Sparkles className="h-3.5 w-3.5 text-[#C9A24D]" />
            Demo Role Quick Sign-In
          </p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickDemoLogin('admin@aurashot.in', 'Admin@1234')}
              className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2 text-xs font-semibold text-[#141413] hover:border-[#C9A24D]"
            >
              Admin
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickDemoLogin('photographer@aurashot.in', 'Photo@1234')}
              className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2 text-xs font-semibold text-[#141413] hover:border-[#C9A24D]"
            >
              Photographer
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickDemoLogin('guest@aurashot.in', 'Guest@1234')}
              className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2 text-xs font-semibold text-[#141413] hover:border-[#C9A24D]"
            >
              Guest
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

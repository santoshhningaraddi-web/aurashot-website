import { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import {
  Camera,
  KeyRound,
  ArrowRight,
  ArrowLeft,
  Mail,
  Smartphone,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const queryToken = (searchParams.get('token') || '').trim();
  const stateToken =
    typeof location.state?.resetToken === 'string' ? location.state.resetToken.trim() : '';
  const resetToken = queryToken || stateToken;
  const isResetView = location.pathname === '/reset-password' || Boolean(resetToken);

  const {
    getOtpStatus,
    requestPasswordResetOtp,
    resendPasswordResetOtp,
    verifyPasswordResetOtp,
    validatePasswordResetToken,
    confirmPasswordReset,
  } = useAuth();

  // Recovery method & OTP challenge state
  const [channel, setChannel] = useState('email'); // 'email' | 'sms'
  const [email, setEmail] = useState(() => {
    const prefilled = location.state?.email;
    return typeof prefilled === 'string' && prefilled.includes('@') ? prefilled : '';
  });
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState(null);
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestError, setRequestError] = useState('');

  const [otpChallenge, setOtpChallenge] = useState(null);
  const [otpError, setOtpError] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);

  // Reset Password form state
  const [validatingToken, setValidatingToken] = useState(Boolean(resetToken));
  const [tokenValid, setTokenValid] = useState(false);
  const [tokenError, setTokenError] = useState('');
  const [maskedTarget, setMaskedTarget] = useState(location.state?.maskedTarget || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetDone, setResetDone] = useState(false);

  const loadDeliveryStatus = useCallback(() => {
    getOtpStatus()
      .then((data) => setDeliveryStatus(data))
      .catch(() => {});
  }, [getOtpStatus]);

  useEffect(() => {
    loadDeliveryStatus();
  }, [loadDeliveryStatus]);

  useEffect(() => {
    if (!isResetView) {
      setValidatingToken(false);
      setTokenValid(false);
      setTokenError('');
      setResetDone(false);
      return;
    }

    if (!resetToken) {
      setValidatingToken(false);
      setTokenValid(false);
      setTokenError('Missing or invalid password reset session. Please verify via OTP first.');
      return;
    }

    let cancelled = false;
    setValidatingToken(true);
    setTokenError('');
    setTokenValid(false);
    setResetDone(false);

    validatePasswordResetToken(resetToken)
      .then((data) => {
        if (cancelled) return;
        setTokenValid(Boolean(data.valid));
        setMaskedTarget(data.maskedTarget || data.maskedEmail || location.state?.maskedTarget || '');
      })
      .catch((err) => {
        if (cancelled) return;
        setTokenValid(false);
        setTokenError(
          getApiErrorMessage(
            err,
            'This password reset session is invalid or has expired. Please request a new OTP.'
          )
        );
      })
      .finally(() => {
        if (!cancelled) setValidatingToken(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isResetView, resetToken, validatePasswordResetToken, location.state?.maskedTarget]);

  const switchChannel = (nextChannel) => {
    setChannel(nextChannel);
    setRequestError('');
    setOtpError('');
  };

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setRequestError('');
    setOtpError('');

    let payload;
    if (channel === 'email') {
      const trimmedEmail = email.trim();
      if (!EMAIL_REGEX.test(trimmedEmail)) {
        const msg = 'Please enter a valid registered email address.';
        setRequestError(msg);
        toast.error(msg);
        return;
      }
      payload = {
        channel: 'email',
        email: trimmedEmail,
      };
    } else {
      const phoneCheck = normalizeMobileInput(phoneInput, countryCode);
      if (!phoneCheck.valid) {
        setRequestError(phoneCheck.error);
        toast.error(phoneCheck.error);
        return;
      }
      payload = {
        channel: 'sms',
        phone: phoneCheck.normalized,
        countryCode: countryCode === 'CUSTOM' ? '' : countryCode,
      };
    }

    try {
      setRequestSubmitting(true);
      const challenge = await requestPasswordResetOtp(payload);
      setOtpChallenge(challenge);
      toast.success(challenge.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not send verification OTP.');
      setRequestError(msg);
      toast.error(msg);
    } finally {
      setRequestSubmitting(false);
    }
  };

  const handleVerifyOtp = async (otpCode) => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');

    try {
      setVerifyingOtp(true);
      const data = await verifyPasswordResetOtp({
        challengeId: otpChallenge.challengeId,
        otp: otpCode,
      });
      toast.success(data.message || 'OTP verified! Create your new password.');
      setOtpChallenge(null);
      navigate('/reset-password', {
        replace: true,
        state: {
          resetToken: data.resetToken,
          maskedTarget: data.maskedTarget || otpChallenge.maskedTarget,
        },
      });
    } catch (err) {
      const msg = getApiErrorMessage(err, 'OTP verification failed');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');

    try {
      setResendingOtp(true);
      const updated = await resendPasswordResetOtp(otpChallenge.challengeId);
      setOtpChallenge({
        ...updated,
        purpose: updated.purpose || otpChallenge.purpose,
      });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet.');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setResendingOtp(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setResetError('');

    if (newPassword.length < 6) {
      const msg = 'New password must be at least 6 characters long.';
      setResetError(msg);
      toast.error(msg);
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = 'New password and confirm password do not match.';
      setResetError(msg);
      toast.error(msg);
      return;
    }

    try {
      setResetSubmitting(true);
      const data = await confirmPasswordReset({
        token: resetToken,
        password: newPassword,
        confirmPassword,
      });
      setResetDone(true);
      setNewPassword('');
      setConfirmPassword('');
      toast.success(data.message || 'Password reset successful!');
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not reset password. Please request a new OTP.');
      setResetError(msg);
      toast.error(msg);
    } finally {
      setResetSubmitting(false);
    }
  };

  const selectedChannelUnconfigured =
    deliveryStatus &&
    ((channel === 'email' && !deliveryStatus.emailConfigured) ||
      (channel === 'sms' && !deliveryStatus.smsConfigured));

  const selectedChannelSelfManagedDev =
    deliveryStatus &&
    (channel === 'email'
      ? deliveryStatus.emailSelfManagedActive ?? deliveryStatus.selfManagedDevActive
      : deliveryStatus.smsSelfManagedActive ??
        (deliveryStatus.selfManagedDevActive && !deliveryStatus.smsLiveConfigured));

  return (
    <div className="flex min-h-[calc(100vh-70px)] items-center justify-center px-4 py-10 sm:py-12">
      <div className="w-full max-w-md rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-8">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            {isResetView ? <KeyRound className="h-6 w-6" /> : <Camera className="h-6 w-6" />}
          </div>
          <h1 className="mt-4 font-display text-3xl font-bold text-[#141413]">
            Reset Your Password
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            {isResetView
              ? maskedTarget
                ? `Create and confirm a new password for ${maskedTarget}`
                : 'Create and confirm your new AuraShot password'
              : otpChallenge
              ? 'Enter the 6-digit verification code to continue'
              : 'Recover your account via Email OTP or Mobile SMS OTP'}
          </p>
        </div>

        {isResetView ? (
          <div className="mt-6">
            {validatingToken ? (
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
                <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
                <p className="text-xs font-medium text-[#6D6A64]">
                  Verifying password reset session...
                </p>
              </div>
            ) : resetDone ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-bold">Password reset successful!</p>
                    <p className="mt-1 leading-relaxed">
                      Your AuraShot password has been updated securely. You can now sign in with
                      your new password.
                    </p>
                  </div>
                </div>
                <Link
                  to="/auth"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926]"
                >
                  Sign In Now
                  <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
                </Link>
              </div>
            ) : !tokenValid ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>
                    {tokenError || 'This password reset session is invalid or has expired.'}
                  </span>
                </div>
                <Link
                  to="/forgot-password"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926]"
                >
                  Request New OTP
                  <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
                </Link>
              </div>
            ) : (
              <form onSubmit={handleResetSubmit} noValidate className="space-y-4">
                {resetError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <span>{resetError}</span>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#141413]">
                    New Password <span className="text-red-600">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-3.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                      className="absolute right-2.5 top-2.5 rounded-lg p-1 text-[#6D6A64] transition hover:text-[#141413]"
                    >
                      {showNewPassword ? (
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
                  <div className="relative">
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-3.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={
                        showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                      }
                      className="absolute right-2.5 top-2.5 rounded-lg p-1 text-[#6D6A64] transition hover:text-[#141413]"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
                  {resetSubmitting ? 'Updating Password...' : 'Reset Password'}
                  <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
                </button>
              </form>
            )}
          </div>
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
              submitting={verifyingOtp}
              resending={resendingOtp}
              errorMsg={otpError}
              submitLabel="Verify OTP & Reset Password"
            />
          </div>
        ) : (
          <form onSubmit={handleRequestOtp} noValidate className="mt-6 space-y-4">
            {requestError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{requestError}</span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#141413]">
                Recovery Method
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => switchChannel('email')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === 'email'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Reset using Email
                </button>
                <button
                  type="button"
                  onClick={() => switchChannel('sms')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === 'sms'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Reset using Mobile Number
                </button>
              </div>
            </div>

            {selectedChannelUnconfigured && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                No live {channel === 'email' ? 'email' : 'SMS'} delivery provider is configured on
                the backend.
              </div>
            )}

            {selectedChannelSelfManagedDev && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Self-managed dev mode active: generated OTPs for registered accounts are printed in
                your local backend terminal (no external {channel === 'email' ? 'email' : 'SMS'} is
                sent).
              </div>
            )}

            {channel === 'email' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Registered Email Address <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#6D6A64]" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-10 pr-3.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Registered Mobile Number <span className="text-red-600">*</span>
                </label>
                <PhoneCountryInput
                  countryCode={countryCode}
                  onCountryCodeChange={setCountryCode}
                  value={phoneInput}
                  onChange={setPhoneInput}
                  required
                />
                <p className="mt-1 text-[11px] text-[#6D6A64]">
                  Supports +91 India (10 digits) and international country codes (+1, +44, +971,
                  etc.).
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={requestSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
              {requestSubmitting ? 'Sending 6-Digit OTP...' : 'Send OTP'}
              <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
            </button>
          </form>
        )}

        <div className="mt-6 border-t border-[#141413]/10 pt-4 text-center">
          <Link
            to="/auth"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#A37F33] transition hover:text-[#141413]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}

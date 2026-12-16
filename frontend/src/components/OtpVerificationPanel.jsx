import { useState, useEffect, useRef } from 'react';
import {
  Mail,
  Smartphone,
  ShieldCheck,
  RefreshCw,
  ArrowLeft,
  Clock,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function OtpVerificationPanel({
  challenge,
  onVerify,
  onResend,
  onBack,
  submitting = false,
  resending = false,
  errorMsg = '',
  compact = false,
  submitLabel = 'Verify & Continue',
}) {
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [expiresLeft, setExpiresLeft] = useState(challenge?.expiresInSeconds ?? 300);
  const [cooldownLeft, setCooldownLeft] = useState(challenge?.resendAfterSeconds ?? 60);
  const inputRefs = useRef([]);

  useEffect(() => {
    setDigits(['', '', '', '', '', '']);
    setExpiresLeft(challenge?.expiresInSeconds ?? 300);
    setCooldownLeft(challenge?.resendAfterSeconds ?? 60);
    setTimeout(() => inputRefs.current[0]?.focus(), 50);
  }, [challenge]);

  useEffect(() => {
    const timer = setInterval(() => {
      setExpiresLeft((prev) => Math.max(0, prev - 1));
      setCooldownLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [challenge?.challengeId]);

  const code = digits.join('');
  const isExpired = expiresLeft <= 0;

  const handleDigitChange = (index, rawVal) => {
    const clean = rawVal.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      const chars = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      chars.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      const focusIdx = Math.min(5, chars.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean[0];
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((ch, idx) => {
      next[idx] = ch;
    });
    setDigits(next);
    inputRefs.current[Math.min(5, pasted.length)]?.focus();
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (code.length !== 6 || isExpired || submitting) return;
    onVerify(code);
  };

  const isEmail = challenge?.channel === 'email';
  const isSelfManagedDev =
    challenge?.deliveryMode === 'self_managed_dev' || challenge?.deliveryMode === 'console';

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      <div className="rounded-2xl border border-[#C9A24D]/35 bg-[#FAF8F5] p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#141413] text-[#E6CC8F]">
            {isEmail ? <Mail className="h-5 w-5" /> : <Smartphone className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A24D]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#8C6A1D]">
              <ShieldCheck className="h-3 w-3" />
              {isEmail ? 'Email OTP Verification' : 'Mobile SMS OTP Verification'}
            </span>
            <p className="mt-1.5 text-sm font-semibold text-[#141413]">
              {isSelfManagedDev
                ? 'Enter the 6-digit OTP generated for '
                : 'Enter the 6-digit code sent to '}
              <span className="font-mono text-[#A37F33]">{challenge?.maskedTarget}</span>
            </p>
            {isSelfManagedDev && (
              <p className="mt-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
                Dev mode (self-managed OTP): no external {isEmail ? 'email' : 'SMS'} provider is
                configured, so no real {isEmail ? 'email' : 'SMS'} was sent. View the 6-digit OTP
                in your local backend terminal.
              </p>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs">
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  isExpired ? 'text-red-600' : 'text-[#6D6A64]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {isExpired ? 'OTP expired — resend to continue' : `Expires in ${formatCountdown(expiresLeft)}`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="space-y-4">
        <div>
          <label className="mb-2 block text-center text-xs font-semibold uppercase tracking-wider text-[#6D6A64]">
            6-Digit Verification Code
          </label>
          <div className="mx-auto grid max-w-[290px] grid-cols-6 gap-1.5 sm:max-w-sm sm:gap-2.5" onPaste={handlePaste}>
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  inputRefs.current[idx] = el;
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                maxLength={6}
                value={digit}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                aria-label={`OTP digit ${idx + 1}`}
                className={`${
                  compact ? 'h-11 w-full text-base sm:h-12' : 'h-12 w-full text-lg sm:h-14'
                } rounded-xl border border-[#141413]/20 bg-[#FAF8F5] text-center font-mono font-bold text-[#141413] outline-none transition focus:border-[#C9A24D] focus:bg-white focus:ring-2 focus:ring-[#C9A24D]/25`}
              />
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={code.length !== 6 || isExpired || submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCircle2 className="h-4 w-4 text-[#C9A24D]" />
          {submitting ? 'Verifying OTP...' : submitLabel}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#141413]/10 pt-3 text-xs">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 font-semibold text-[#6D6A64] hover:text-[#141413]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Edit Details
        </button>

        <button
          type="button"
          disabled={cooldownLeft > 0 || resending}
          onClick={onResend}
          className="inline-flex items-center gap-1.5 font-bold text-[#A37F33] transition hover:text-[#141413] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
          {resending
            ? 'Sending...'
            : cooldownLeft > 0
            ? `Resend OTP in ${cooldownLeft}s`
            : 'Resend OTP'}
        </button>
      </div>
    </div>
  );
}

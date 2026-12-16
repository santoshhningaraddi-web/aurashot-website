import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Camera,
  Mail,
  Smartphone,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Upload,
  MapPin,
  Briefcase,
  Globe,
  Building2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

export default function PhotographerRegisterPage() {
  const navigate = useNavigate();
  const {
    getOtpStatus,
    requestPhotographerRegisterOtp,
    resendPhotographerRegisterOtp,
    verifyPhotographerRegisterOtp,
  } = useAuth();

  const [channel, setChannel] = useState('email'); // 'email' | 'sms'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [studioName, setStudioName] = useState('');
  const [location, setLocation] = useState('');
  const [experience, setExperience] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [profilePhoto, setProfilePhoto] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');

  const [deliveryStatus, setDeliveryStatus] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [formError, setFormError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpChallenge, setOtpChallenge] = useState(null);

  const loadDeliveryStatus = useCallback(() => {
    getOtpStatus()
      .then((d) => setDeliveryStatus(d))
      .catch(() => {});
  }, [getOtpStatus]);

  useEffect(() => {
    loadDeliveryStatus();
  }, [loadDeliveryStatus]);

  useEffect(() => {
    return () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  const handlePhotoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Please upload a JPEG, PNG, or WEBP profile photo.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      toast.error('Profile photo must be 6MB or smaller.');
      return;
    }
    if (photoPreview) URL.revokeObjectURL(photoPreview);
    setProfilePhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    setFormError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setOtpError('');

    const phoneCheck = normalizeMobileInput(phoneInput, countryCode);
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.error);
      toast.error(phoneCheck.error);
      return;
    }

    if (password.length < 6) {
      const msg = 'Password must be at least 6 characters.';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    if (password !== confirmPassword) {
      const msg = 'Password and Confirm Password do not match.';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    if (!profilePhoto) {
      const msg = 'Please upload your profile photo to complete studio registration.';
      setFormError(msg);
      toast.error(msg);
      return;
    }

    try {
      setSubmitting(true);
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('email', email.trim());
      fd.append('phone', phoneCheck.normalized);
      fd.append('countryCode', countryCode === 'CUSTOM' ? '' : countryCode);
      fd.append('password', password);
      fd.append('confirmPassword', confirmPassword);
      fd.append('studioName', studioName.trim());
      fd.append('location', location.trim());
      fd.append('experience', experience.trim());
      fd.append('portfolioUrl', portfolioUrl.trim());
      fd.append('channel', channel);
      fd.append('profilePhoto', profilePhoto);

      const challenge = await requestPhotographerRegisterOtp(fd);
      setOtpChallenge(challenge);
      toast.success(challenge.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not submit photographer application');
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
      await verifyPhotographerRegisterOtp({
        challengeId: otpChallenge.challengeId,
        otp: otpCode,
      });
      toast.success('Application verified! Awaiting admin approval.');
      navigate('/photographer/status', { replace: true });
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
      const updated = await resendPhotographerRegisterOtp(otpChallenge.challengeId);
      setOtpChallenge({ ...updated, purpose: updated.purpose || 'register' });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  };

  const selfManagedActive =
    deliveryStatus &&
    (channel === 'email'
      ? deliveryStatus.emailSelfManagedActive ?? deliveryStatus.selfManagedDevActive
      : deliveryStatus.smsSelfManagedActive ??
        (deliveryStatus.selfManagedDevActive && !deliveryStatus.smsLiveConfigured));

  return (
    <div className="flex min-h-[calc(100vh-70px)] items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-xl sm:p-9">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            <Camera className="h-6 w-6" />
          </div>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            AuraShot Photographer Partner
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#141413]">
            {otpChallenge ? 'Verify Your Contact OTP' : 'Photographer Studio Registration'}
          </h1>
          <p className="mt-1 text-sm text-[#6D6A64]">
            {otpChallenge
              ? 'Enter the 6-digit verification code to finalize and submit your application'
              : 'Apply with your verified studio credentials. Admin approval unlocks live event galleries and DSLR tethering.'}
          </p>
        </div>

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
              submitLabel="Verify & Submit Application"
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            {formError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            {/* Profile Photo Upload */}
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-[#141413]/20 bg-[#FAF8F5] p-4 sm:flex-row">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#141413]/15 bg-white">
                {photoPreview ? (
                  <img src={photoPreview} alt="Profile preview" className="h-full w-full object-cover" />
                ) : (
                  <Camera className="h-7 w-7 text-[#C9A24D]" />
                )}
              </div>
              <div className="flex-1 text-center sm:text-left">
                <p className="text-xs font-bold text-[#141413]">
                  Profile Photo <span className="text-red-600">*</span>
                </p>
                <p className="mt-0.5 text-[11px] text-[#6D6A64]">
                  JPEG, PNG, or WEBP portrait (max 6MB). Displayed on your studio application.
                </p>
                <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#141413]/20 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141413] transition hover:border-[#C9A24D]">
                  <Upload className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {profilePhoto ? 'Change Photo' : 'Upload Profile Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                    className="hidden"
                  />
                </label>
                {profilePhoto && (
                  <span className="ml-2 text-[11px] font-medium text-emerald-700">
                    {profilePhoto.name}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Full Name <span className="text-red-600">*</span>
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

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Studio Name <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#6D6A64]" />
                  <input
                    type="text"
                    required
                    value={studioName}
                    onChange={(e) => setStudioName(e.target.value)}
                    placeholder="Lumiere Royal Studios"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Email Address <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="studio@example.com"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Location <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#6D6A64]" />
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Udaipur, Rajasthan"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#141413]">
                Mobile Number with Country Code <span className="text-red-600">*</span>
              </label>
              <PhoneCountryInput
                countryCode={countryCode}
                onCountryCodeChange={setCountryCode}
                value={phoneInput}
                onChange={setPhoneInput}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Photography Experience <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Briefcase className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#6D6A64]" />
                  <input
                    type="text"
                    required
                    value={experience}
                    onChange={(e) => setExperience(e.target.value)}
                    placeholder="6 years — Weddings & Corporate"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Portfolio URL <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <Globe className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#6D6A64]" />
                  <input
                    type="url"
                    required
                    value={portfolioUrl}
                    onChange={(e) => setPortfolioUrl(e.target.value)}
                    placeholder="https://yourstudio.com/portfolio"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2.5 pl-9 pr-3.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#141413]">
                  Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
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
                    placeholder="Re-enter password"
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-10 text-sm outline-none focus:border-[#C9A24D]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-3 top-2.5 text-[#6D6A64]"
                    aria-label="Toggle confirm password visibility"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#141413]">
                Contact Verification Method (OTP)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setChannel('email')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === 'email'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  Verify via Email OTP
                </button>
                <button
                  type="button"
                  onClick={() => setChannel('sms')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    channel === 'sms'
                      ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                      : 'border-[#141413]/15 bg-[#FAF8F5] text-[#6D6A64]'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  Verify via Mobile SMS OTP
                </button>
              </div>
            </div>

            {selfManagedActive && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Self-managed dev mode active: generated 6-digit OTPs appear in your backend terminal.
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#141413] py-3.5 text-sm font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
              {submitting ? 'Sending Verification OTP...' : 'Continue & Verify via OTP'}
              <ArrowRight className="h-4 w-4 text-[#C9A24D]" />
            </button>

            <p className="text-center text-xs text-[#6D6A64]">
              Already registered as a Photographer?{' '}
              <Link
                to="/photographer/login"
                className="font-bold text-[#141413] underline decoration-[#C9A24D] underline-offset-2"
              >
                Photographer Login
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

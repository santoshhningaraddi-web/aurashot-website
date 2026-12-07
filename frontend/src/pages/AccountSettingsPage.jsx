import { useState, useEffect } from 'react';
import { KeyRound, UserCheck, Mail, Smartphone, CheckCircle2, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

export default function AccountSettingsPage() {
  const {
    user,
    refreshUser,
    requestContactVerifyOtp,
    resendContactVerifyOtp,
    verifyContactOtp,
  } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState(user?.phone || '');
  const [studioName, setStudioName] = useState(user?.studioName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [verifyEmailInput, setVerifyEmailInput] = useState(user?.email || '');
  const [verifyCountryCode, setVerifyCountryCode] = useState('+91');
  const [verifyPhoneInput, setVerifyPhoneInput] = useState(user?.phone || '');
  const [otpChallenge, setOtpChallenge] = useState(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpResending, setOtpResending] = useState(false);
  const [otpError, setOtpError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    setName(user?.name || '');
    setPhone(user?.phone || '');
    setStudioName(user?.studioName || '');
    setBio(user?.bio || '');
    setVerifyEmailInput(user?.email || '');
    setVerifyPhoneInput(user?.phone || '');
  }, [user]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      setSavingProfile(true);
      let normalizedPhone = '';
      if (phone.trim()) {
        const check = normalizeMobileInput(phone, countryCode);
        if (!check.valid) {
          toast.error(check.error);
          return;
        }
        normalizedPhone = check.normalized;
      }
      await api.patch('/auth/profile', {
        name,
        phone: normalizedPhone,
        countryCode: countryCode === 'CUSTOM' ? '' : countryCode,
        studioName,
        bio,
      });
      await refreshUser();
      toast.success('Profile updated');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update profile'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendContactOtp = async (channel) => {
    setOtpError('');
    try {
      setOtpBusy(true);
      if (channel === 'email') {
        const challenge = await requestContactVerifyOtp({
          channel: 'email',
          email: verifyEmailInput,
        });
        setOtpChallenge(challenge);
        toast.success(challenge.message);
      } else {
        const check = normalizeMobileInput(verifyPhoneInput, verifyCountryCode);
        if (!check.valid) {
          toast.error(check.error);
          return;
        }
        const challenge = await requestContactVerifyOtp({
          channel: 'sms',
          phone: check.normalized,
          countryCode: verifyCountryCode === 'CUSTOM' ? '' : verifyCountryCode,
        });
        setOtpChallenge(challenge);
        toast.success(challenge.message);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to send verification OTP'));
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyContactOtp = async (otpCode) => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');
    try {
      setOtpBusy(true);
      const res = await verifyContactOtp({
        challengeId: otpChallenge.challengeId,
        otp: otpCode,
      });
      setOtpChallenge(null);
      toast.success(res.message || 'Contact verified!');
    } catch (err) {
      const msg = getApiErrorMessage(err, 'OTP verification failed');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setOtpBusy(false);
    }
  };

  const handleResendContactOtp = async () => {
    if (!otpChallenge?.challengeId) return;
    setOtpError('');
    try {
      setOtpResending(true);
      const updated = await resendContactVerifyOtp(otpChallenge.challengeId);
      setOtpChallenge({
        ...updated,
        purpose: updated.purpose || otpChallenge.purpose,
      });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setOtpResending(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    try {
      setSavingPwd(true);
      await api.post('/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      toast.success('Password changed successfully');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to change password'));
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">Account</p>
        <h1 className="font-display text-3xl font-bold text-[#141413]">Profile & Security</h1>
      </div>

      {/* Email & Mobile OTP Verification */}
      <div className="space-y-4 rounded-3xl border border-[#C9A24D]/30 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
            <Mail className="h-4 w-4 text-[#C9A24D]" />
            Email & Mobile OTP Verification
          </h2>
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                user?.emailVerified
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {user?.emailVerified ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <ShieldAlert className="h-3 w-3" />
              )}
              Email {user?.emailVerified ? 'Verified' : 'Unverified'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 ${
                user?.phoneVerified
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {user?.phoneVerified ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <ShieldAlert className="h-3 w-3" />
              )}
              Mobile {user?.phoneVerified ? 'Verified' : 'Unverified'}
            </span>
          </div>
        </div>

        {otpChallenge ? (
          <OtpVerificationPanel
            compact
            challenge={otpChallenge}
            onVerify={handleVerifyContactOtp}
            onResend={handleResendContactOtp}
            onBack={() => {
              setOtpChallenge(null);
              setOtpError('');
            }}
            submitting={otpBusy}
            resending={otpResending}
            errorMsg={otpError}
            submitLabel="Verify & Save Contact"
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] p-4">
              <label className="flex items-center gap-1.5 text-xs font-bold text-[#141413]">
                <Mail className="h-3.5 w-3.5 text-[#C9A24D]" />
                Email OTP Verification
              </label>
              <input
                type="email"
                value={verifyEmailInput}
                onChange={(e) => setVerifyEmailInput(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#141413]/15 bg-white px-3 py-2 text-sm outline-none focus:border-[#C9A24D]"
              />
              <button
                type="button"
                disabled={otpBusy || !verifyEmailInput.trim()}
                onClick={() => handleSendContactOtp('email')}
                className="w-full rounded-xl bg-[#141413] py-2 text-xs font-bold text-[#E6CC8F] hover:bg-[#2A2926] disabled:opacity-50"
              >
                {otpBusy ? 'Sending...' : 'Send Email OTP'}
              </button>
            </div>

            <div className="space-y-2 rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] p-4">
              <label className="flex items-center gap-1.5 text-xs font-bold text-[#141413]">
                <Smartphone className="h-3.5 w-3.5 text-[#C9A24D]" />
                Mobile SMS OTP Verification
              </label>
              <PhoneCountryInput
                compact
                countryCode={verifyCountryCode}
                onCountryCodeChange={setVerifyCountryCode}
                value={verifyPhoneInput}
                onChange={setVerifyPhoneInput}
              />
              <button
                type="button"
                disabled={otpBusy || !verifyPhoneInput.trim()}
                onClick={() => handleSendContactOtp('sms')}
                className="w-full rounded-xl bg-[#141413] py-2 text-xs font-bold text-[#E6CC8F] hover:bg-[#2A2926] disabled:opacity-50"
              >
                {otpBusy ? 'Sending...' : 'Send Mobile SMS OTP'}
              </button>
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
          <UserCheck className="h-4 w-4 text-[#C9A24D]" />
          Profile Information
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Phone (with Country Code)</label>
            <PhoneCountryInput
              countryCode={countryCode}
              onCountryCodeChange={setCountryCode}
              value={phone}
              onChange={setPhone}
            />
          </div>
          {user?.role !== 'guest' && (
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold">Studio / Brand Name</label>
              <input
                type="text"
                value={studioName}
                onChange={(e) => setStudioName(e.target.value)}
                className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
              />
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="rounded-xl bg-[#141413] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#2A2926]"
        >
          {savingProfile ? 'Saving...' : 'Save Profile'}
        </button>
      </form>

      <form
        onSubmit={handleChangePassword}
        className="space-y-4 rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm"
      >
        <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
          <KeyRound className="h-4 w-4 text-[#C9A24D]" />
          Change / Set Password
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              Current Password <span className="font-normal text-[#6D6A64]">(if set)</span>
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">New Password (min 6 chars)</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingPwd}
          className="rounded-xl bg-[#C9A24D] px-5 py-2.5 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F]"
        >
          {savingPwd ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}

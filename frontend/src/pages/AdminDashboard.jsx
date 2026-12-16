import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import {
  Calendar,
  Users,
  Camera,
  Images,
  HardDrive,
  Activity,
  Cpu,
  UserPlus,
  Trash2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  Eye,
  MapPin,
  Briefcase,
  Globe,
  X,
  KeyRound,
  Copy,
  RefreshCw,
  Pencil,
  EyeOff,
  Shield,
  ShieldCheck,
  Mail,
  Lock,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, formatBytes, resolveMediaUrl, getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeMobileInput } from '../utils/phone';
import PhoneCountryInput from '../components/PhoneCountryInput';
import OtpVerificationPanel from '../components/OtpVerificationPanel';

export default function AdminDashboard() {
  const { user: currentUser, changePasswordAndRefresh } = useAuth();
  const [analytics, setAnalytics] = useState(null);
  const [users, setUsers] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [adminCounts, setAdminCounts] = useState({ total: 0, active: 0, inactive: 0 });
  const [adminForm, setAdminForm] = useState({
    name: '',
    email: '',
    phone: '',
    countryCode: '+91',
    password: '',
    confirmPassword: '',
  });
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [adminOtpChallenge, setAdminOtpChallenge] = useState(null);
  const [adminOtpError, setAdminOtpError] = useState('');
  const [resendingAdminOtp, setResendingAdminOtp] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [savingAdminEdit, setSavingAdminEdit] = useState(false);

  const [selfPwdForm, setSelfPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showSelfPwd, setShowSelfPwd] = useState(false);
  const [changingSelfPwd, setChangingSelfPwd] = useState(false);

  const [photographers, setPhotographers] = useState([]);
  const [photographerCounts, setPhotographerCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [photographerFilter, setPhotographerFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [photographerSearch, setPhotographerSearch] = useState('');
  const [selectedProfile, setSelectedProfile] = useState(null);
  const [editingPhotographer, setEditingPhotographer] = useState(null);
  const [savingPhotographerEdit, setSavingPhotographerEdit] = useState(false);

  // Admin-Controlled Create Photographer state
  const [photographerForm, setPhotographerForm] = useState({
    name: '',
    email: '',
    phone: '',
    studioName: '',
    photographerId: '',
    temporaryPassword: '',
  });
  const [showTempPassword, setShowTempPassword] = useState(false);
  const [generatingId, setGeneratingId] = useState(false);
  const [creatingPhotographer, setCreatingPhotographer] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState(null);
  const [events, setEvents] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [tab, setTab] = useState('analytics'); // 'analytics' | 'photographers' | 'events' | 'users' | 'photos'
  const [loading, setLoading] = useState(true);

  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'photographer',
    studioName: '',
  });
  const [creatingUser, setCreatingUser] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [anRes, admRes, uRes, phRes, eRes, pRes] = await Promise.all([
        api.get('/admin/analytics'),
        api.get('/admin/admins'),
        api.get('/admin/users'),
        api.get('/admin/photographers'),
        api.get('/events'),
        api.get('/admin/photos?limit=36'),
      ]);
      setAnalytics(anRes.data);
      setAdmins(admRes.data.admins || []);
      setAdminCounts(admRes.data.counts || { total: 0, active: 0, inactive: 0 });
      setUsers(uRes.data.users || []);
      setPhotographers(phRes.data.photographers || []);
      setPhotographerCounts(
        phRes.data.counts || { pending: 0, approved: 0, rejected: 0, total: 0 }
      );
      setEvents(eRes.data.events || []);
      setPhotos(pRes.data.photos || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load admin console');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      setCreatingUser(true);
      await api.post('/admin/users', newUser);
      toast.success(`Created ${newUser.role} account for ${newUser.email}`);
      setNewUser({
        name: '',
        email: '',
        phone: '',
        password: '',
        role: 'photographer',
        studioName: '',
      });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not create user');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleReviewPhotographer = async (photographer, decision) => {
    let reason = '';
    if (decision === 'rejected') {
      const prompted = window.prompt(
        `Optional rejection reason for ${photographer.name}:`,
        'Portfolio or studio verification could not be confirmed.'
      );
      if (prompted === null) return;
      reason = prompted.trim();
    }
    try {
      const res = await api.patch(`/admin/photographers/${photographer._id}/review`, {
        decision,
        reason,
      });
      toast.success(res.data.message || `Photographer ${decision}`);
      if (selectedProfile?._id === photographer._id) {
        setSelectedProfile(res.data.user);
      }
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not update application status');
    }
  };

  const handleToggleUserStatus = async (user) => {
    try {
      await api.patch(`/admin/users/${user._id}`, { isActive: !user.isActive });
      toast.success(`${user.name} is now ${!user.isActive ? 'active' : 'suspended'}`);
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update user'));
    }
  };

  const handleRequestAdminOtp = async (e) => {
    e.preventDefault();
    setAdminOtpError('');

    const phoneCheck = normalizeMobileInput(adminForm.phone, adminForm.countryCode);
    if (!phoneCheck.valid) {
      toast.error(phoneCheck.error);
      return;
    }
    if (adminForm.password.length < 8) {
      toast.error('Admin password must be at least 8 characters.');
      return;
    }
    if (adminForm.password !== adminForm.confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }

    try {
      setCreatingAdmin(true);
      const res = await api.post('/admin/admins/request-otp', {
        name: adminForm.name.trim(),
        email: adminForm.email.trim(),
        phone: phoneCheck.normalized,
        countryCode: adminForm.countryCode === 'CUSTOM' ? '' : adminForm.countryCode,
        password: adminForm.password,
        confirmPassword: adminForm.confirmPassword,
      });
      setAdminOtpChallenge(res.data);
      toast.success(res.data.message);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not initiate admin Email OTP'));
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleVerifyAdminOtp = async (otpCode) => {
    if (!adminOtpChallenge?.challengeId) return;
    setAdminOtpError('');
    try {
      setCreatingAdmin(true);
      const res = await api.post('/admin/admins/verify-otp', {
        challengeId: adminOtpChallenge.challengeId,
        otp: otpCode,
      });
      toast.success(res.data.message || 'Administrator added and verified!');
      setAdminOtpChallenge(null);
      setAdminForm({
        name: '',
        email: '',
        phone: '',
        countryCode: '+91',
        password: '',
        confirmPassword: '',
      });
      loadAll();
    } catch (err) {
      const msg = getApiErrorMessage(err, 'OTP verification failed');
      setAdminOtpError(msg);
      toast.error(msg);
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleResendAdminOtp = async () => {
    if (!adminOtpChallenge?.challengeId) return;
    setAdminOtpError('');
    try {
      setResendingAdminOtp(true);
      const res = await api.post('/admin/admins/resend-otp', {
        challengeId: adminOtpChallenge.challengeId,
      });
      setAdminOtpChallenge({ ...res.data, purpose: 'admin_create' });
      toast.success(res.data.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setAdminOtpError(msg);
      toast.error(msg);
    } finally {
      setResendingAdminOtp(false);
    }
  };

  const handleToggleAdminActive = async (adminAcc) => {
    try {
      const nextActive = !adminAcc.isActive;
      await api.patch(`/admin/admins/${adminAcc._id}`, { isActive: nextActive });
      toast.success(`${adminAcc.name} ${nextActive ? 'activated' : 'deactivated'}`);
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update admin status'));
    }
  };

  const handleSaveAdminEdit = async (e) => {
    e.preventDefault();
    if (!editingAdmin) return;
    try {
      setSavingAdminEdit(true);
      const payload = {
        name: editingAdmin.name.trim(),
        email: editingAdmin.email.trim(),
        phone: editingAdmin.phone.trim(),
        countryCode: '+91',
        isActive: editingAdmin.isActive,
      };
      if (editingAdmin.newPassword?.trim()) {
        if (editingAdmin.newPassword.trim().length < 8) {
          toast.error('New admin password must be at least 8 characters.');
          return;
        }
        payload.newPassword = editingAdmin.newPassword.trim();
      }
      await api.patch(`/admin/admins/${editingAdmin._id}`, payload);
      toast.success('Administrator details updated');
      setEditingAdmin(null);
      loadAll();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not update administrator account'));
    } finally {
      setSavingAdminEdit(false);
    }
  };

  const handleSelfPasswordChange = async (e) => {
    e.preventDefault();
    if (selfPwdForm.newPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (selfPwdForm.newPassword !== selfPwdForm.confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    try {
      setChangingSelfPwd(true);
      await changePasswordAndRefresh(selfPwdForm);
      toast.success('Your admin password has been updated.');
      setSelfPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update password'));
    } finally {
      setChangingSelfPwd(false);
    }
  };

  const handleGeneratePhotographerId = async () => {
    try {
      setGeneratingId(true);
      const res = await api.post('/admin/photographers/generate-id');
      setPhotographerForm((prev) => ({ ...prev, photographerId: res.data.photographerId }));
    } catch {
      toast.error('Could not generate unique Photographer ID');
    } finally {
      setGeneratingId(false);
    }
  };

  const handleGenerateTempPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    const arr = new Uint32Array(12);
    window.crypto.getRandomValues(arr);
    const pwd = Array.from(arr, (n) => chars[n % chars.length]).join('');
    setPhotographerForm((prev) => ({ ...prev, temporaryPassword: pwd }));
    setShowTempPassword(true);
  };

  const handleCreatePhotographer = async (e) => {
    e.preventDefault();
    try {
      setCreatingPhotographer(true);
      const tempPwdCopy = photographerForm.temporaryPassword;
      const res = await api.post('/admin/photographers', photographerForm);
      const created = res.data.user;
      setIssuedCredentials({
        name: created.name,
        studioName: created.studioName,
        photographerId: created.photographerId,
        temporaryPassword: tempPwdCopy,
      });
      toast.success(`Photographer account ${created.photographerId} created`);
      setPhotographerForm({
        name: '',
        email: '',
        phone: '',
        studioName: '',
        photographerId: '',
        temporaryPassword: '',
      });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not create photographer account');
    } finally {
      setCreatingPhotographer(false);
    }
  };

  const handleTogglePhotographerActive = async (photographer) => {
    try {
      const nextActive = !photographer.isActive;
      await api.patch(`/admin/photographers/${photographer._id}`, { isActive: nextActive });
      toast.success(`${photographer.name} ${nextActive ? 'activated' : 'deactivated'}`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update photographer status');
    }
  };

  const handleSavePhotographerEdit = async (e) => {
    e.preventDefault();
    if (!editingPhotographer) return;
    try {
      setSavingPhotographerEdit(true);
      const payload = {
        name: editingPhotographer.name,
        email: editingPhotographer.email,
        phone: editingPhotographer.phone,
        studioName: editingPhotographer.studioName,
        photographerId: editingPhotographer.photographerId,
        location: editingPhotographer.location,
        experience: editingPhotographer.experience,
        portfolioUrl: editingPhotographer.portfolioUrl,
        isActive: editingPhotographer.isActive,
      };
      const newTemp = editingPhotographer.newTemporaryPassword?.trim();
      if (newTemp) {
        payload.temporaryPassword = newTemp;
      }
      const res = await api.patch(`/admin/photographers/${editingPhotographer._id}`, payload);
      if (newTemp) {
        setIssuedCredentials({
          name: res.data.user.name,
          studioName: res.data.user.studioName,
          photographerId: res.data.user.photographerId,
          temporaryPassword: newTemp,
        });
      }
      toast.success('Photographer details updated');
      setEditingPhotographer(null);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not update photographer');
    } finally {
      setSavingPhotographerEdit(false);
    }
  };

  const handleRoleChange = async (userId, role) => {
    try {
      await api.patch(`/admin/users/${userId}`, { role });
      toast.success('Role updated');
      loadAll();
    } catch {
      toast.error('Failed to update role');
    }
  };

  const handleDeleteEvent = async (ev) => {
    if (!window.confirm(`Delete event "${ev.title}" and all its photos?`)) return;
    try {
      await api.delete(`/events/${ev._id}`);
      toast.success('Event deleted');
      loadAll();
    } catch {
      toast.error('Failed to delete event');
    }
  };

  const handleDeletePhoto = async (photo) => {
    try {
      await api.delete(`/events/${photo.eventId?._id || photo.eventId}/photos/${photo._id}`);
      toast.success('Photo removed');
      loadAll();
    } catch {
      toast.error('Failed to remove photo');
    }
  };

  if (loading && !analytics) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
      </div>
    );
  }

  const t = analytics?.totals || {};

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            Platform Administration
          </p>
          <h1 className="font-display text-3xl font-bold text-[#141413]">
            Admin Analytics & Governance
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              analytics?.aiHealth?.online
                ? 'bg-emerald-50 text-emerald-800'
                : 'bg-amber-50 text-amber-800'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            AI Face Engine: {analytics?.aiHealth?.online ? 'Online' : 'Offline (Fallback Active)'}
          </span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-7">
        {[
          { label: 'Admins', value: t.totalAdmins ?? admins.length, icon: Shield },
          { label: 'Total Events', value: t.totalEvents || 0, icon: Calendar },
          { label: 'Photographers', value: t.totalPhotographers || 0, icon: Camera },
          { label: 'Guests', value: t.totalGuests || 0, icon: Users },
          { label: 'Total Photos', value: t.totalPhotos || 0, icon: Images },
          { label: 'Storage Used', value: formatBytes(t.totalStorageBytes || 0), icon: HardDrive },
          { label: 'Active DSLRs', value: t.activeAgentsCount || 0, icon: Activity },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-[#141413]/10 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#6D6A64]">{kpi.label}</span>
              <kpi.icon className="h-4 w-4 text-[#C9A24D]" />
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#141413]">{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* Navigation Tabs */}
      <div className="mt-8 flex flex-wrap gap-2 border-b border-[#141413]/10 pb-3">
        {[
          { id: 'analytics', label: 'Analytics & Activity' },
          {
            id: 'admins',
            label: `Admin Management (${adminCounts.total || admins.length})`,
          },
          {
            id: 'photographers',
            label: `Photographers (${photographers.length})${
              photographerCounts.pending > 0 ? ` • ${photographerCounts.pending} Pending` : ''
            }`,
          },
          { id: 'events', label: `All Events (${events.length})` },
          { id: 'users', label: `All Users (${users.length})` },
          { id: 'photos', label: `All Photos (${t.totalPhotos || 0})` },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === item.id
                ? 'bg-[#141413] text-white'
                : 'bg-stone text-[#141413] hover:bg-[#141413]/10'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB: Analytics */}
      {tab === 'analytics' && analytics && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* 14-day Upload Velocity */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
                14-Day Photo Delivery (DSLR vs Web)
              </h3>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.uploadsTimeline || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E1D8" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="dslr"
                      name="DSLR Agent"
                      stackId="1"
                      stroke="#141413"
                      fill="#C9A24D"
                    />
                    <Area
                      type="monotone"
                      dataKey="web"
                      name="Web Studio"
                      stackId="1"
                      stroke="#6D6A64"
                      fill="#E6CC8F"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
                Photos by Event Category
              </h3>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.categoryBreakdown || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E1D8" />
                    <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="photos" name="Photos" fill="#141413" radius={[8, 8, 0, 0]} />
                    <Bar dataKey="events" name="Events" fill="#C9A24D" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Event-wise Photo Stats */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm lg:col-span-7">
              <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#141413]">
                Event-Wise Photo Statistics
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#141413]/10 text-[#6D6A64]">
                      <th className="pb-2 font-semibold">Event</th>
                      <th className="pb-2 font-semibold">Category</th>
                      <th className="pb-2 font-semibold">Photos</th>
                      <th className="pb-2 font-semibold">Storage</th>
                      <th className="pb-2 font-semibold">Guests</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#141413]/5">
                    {(analytics.eventStats || []).map((ev) => (
                      <tr key={ev._id}>
                        <td className="py-2.5 font-semibold text-[#141413]">{ev.title}</td>
                        <td className="py-2.5 capitalize text-[#6D6A64]">{ev.category}</td>
                        <td className="py-2.5 font-mono">{ev.photoCount}</td>
                        <td className="py-2.5 font-mono">{formatBytes(ev.totalBytes)}</td>
                        <td className="py-2.5 font-mono">{ev.guestCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Activity */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm lg:col-span-5">
              <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#141413]">
                Recent Platform Activity
              </h3>
              <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                {(analytics.recentActivity || []).map((act) => (
                  <div
                    key={act._id}
                    className="rounded-xl border border-[#141413]/5 bg-[#FAF8F5] p-3 text-xs"
                  >
                    <p className="font-medium text-[#141413]">{act.summary}</p>
                    <p className="mt-1 font-mono text-[10px] text-[#6D6A64]">
                      {act.action} • {new Date(act.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: Admin Management */}
      {tab === 'admins' && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Create Additional Admin with Email OTP */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6 lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
                    <ShieldCheck className="h-4 w-4 text-[#C9A24D]" />
                    Add New Administrator Account
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6D6A64]">
                    Supports 10+ independent administrators with no account cap. Each new admin must have a unique name, unique email (verified via OTP), mobile number, and individual hashed password.
                  </p>
                </div>
                <span className="rounded-full bg-[#C9A24D]/15 px-3 py-1 text-[11px] font-bold text-[#9A7424]">
                  {adminCounts.active} Active / {adminCounts.total} Total
                </span>
              </div>

              {adminOtpChallenge ? (
                <div className="mt-5">
                  <OtpVerificationPanel
                    challenge={adminOtpChallenge}
                    onVerify={handleVerifyAdminOtp}
                    onResend={handleResendAdminOtp}
                    onBack={() => {
                      setAdminOtpChallenge(null);
                      setAdminOtpError('');
                    }}
                    submitting={creatingAdmin}
                    resending={resendingAdminOtp}
                    errorMsg={adminOtpError}
                    submitLabel="Verify Email & Create Admin"
                  />
                </div>
              ) : (
                <form onSubmit={handleRequestAdminOtp} className="mt-5 space-y-3.5 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-[#141413]">
                        Unique Admin Name <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g., Priya Operations Lead"
                        value={adminForm.name}
                        onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })}
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-[#141413]">
                        Unique Admin Email <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="admin2@aurashot.in"
                        value={adminForm.email}
                        onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-semibold text-[#141413]">
                      Mobile Number <span className="text-red-600">*</span>
                    </label>
                    <PhoneCountryInput
                      countryCode={adminForm.countryCode}
                      onCountryCodeChange={(cc) => setAdminForm({ ...adminForm, countryCode: cc })}
                      value={adminForm.phone}
                      onChange={(val) => setAdminForm({ ...adminForm, phone: val })}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-[#141413]">
                        Individual Password <span className="text-red-600">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showAdminPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          placeholder="Minimum 8 characters"
                          value={adminForm.password}
                          onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                          className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 pr-9 text-sm outline-none focus:border-[#C9A24D]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((v) => !v)}
                          className="absolute right-2.5 top-2.5 text-[#6D6A64]"
                          aria-label="Toggle admin password"
                        >
                          {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-[#141413]">
                        Confirm Password <span className="text-red-600">*</span>
                      </label>
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        placeholder="Re-enter password"
                        value={adminForm.confirmPassword}
                        onChange={(e) =>
                          setAdminForm({ ...adminForm, confirmPassword: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={creatingAdmin}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#141413] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#2A2926] disabled:opacity-50 sm:w-auto"
                  >
                    <Mail className="h-4 w-4 text-[#C9A24D]" />
                    {creatingAdmin ? 'Sending Email OTP...' : 'Send Email OTP & Create Admin'}
                  </button>
                </form>
              )}
            </div>

            {/* Change Current Admin Password */}
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
                  <Lock className="h-4 w-4 text-[#C9A24D]" />
                  Change My Admin Password
                </h3>
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-[#A37F33] hover:underline"
                >
                  Forgot Password?
                </Link>
              </div>
              <p className="mt-0.5 text-xs text-[#6D6A64]">
                Signed in as <strong className="text-[#141413]">{currentUser?.name}</strong> ({currentUser?.email})
              </p>

              <form onSubmit={handleSelfPasswordChange} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="mb-1 block font-semibold">Current Password</label>
                  <input
                    type={showSelfPwd ? 'text' : 'password'}
                    required
                    value={selfPwdForm.currentPassword}
                    onChange={(e) =>
                      setSelfPwdForm({ ...selfPwdForm, currentPassword: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">New Password (min 6 chars)</label>
                  <input
                    type={showSelfPwd ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={selfPwdForm.newPassword}
                    onChange={(e) =>
                      setSelfPwdForm({ ...selfPwdForm, newPassword: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Confirm New Password</label>
                  <input
                    type={showSelfPwd ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={selfPwdForm.confirmPassword}
                    onChange={(e) =>
                      setSelfPwdForm({ ...selfPwdForm, confirmPassword: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#6D6A64]">
                    <input
                      type="checkbox"
                      checked={showSelfPwd}
                      onChange={(e) => setShowSelfPwd(e.target.checked)}
                      className="accent-[#C9A24D]"
                    />
                    Show passwords
                  </label>
                  <button
                    type="submit"
                    disabled={changingSelfPwd}
                    className="min-h-[40px] rounded-xl bg-[#C9A24D] px-4 py-2 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F] disabled:opacity-50"
                  >
                    {changingSelfPwd ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Authorized Administrators List */}
          <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
                  Authorized Administrators ({admins.length})
                </h3>
                <p className="text-xs text-[#6D6A64]">
                  Each administrator logs in independently via Password, Email OTP, or SMS OTP at <code className="font-mono">/admin/login</code>.
                </p>
              </div>
              <span className="rounded-xl bg-stone px-3 py-1.5 text-[11px] font-semibold text-[#141413]">
                Public Admin Registration: Permanently Disabled
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {admins.map((adminAcc, idx) => {
                const isSelf = currentUser?._id === adminAcc._id;
                return (
                  <div
                    key={adminAcc._id}
                    className={`rounded-2xl border p-4 transition ${
                      adminAcc.isActive
                        ? 'border-[#141413]/10 bg-[#FAF8F5]'
                        : 'border-red-200 bg-red-50/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[#141413] px-2 py-0.5 font-mono text-[10px] font-bold text-[#E6CC8F]">
                            #{idx + 1}
                          </span>
                          <p className="truncate font-display text-lg font-bold text-[#141413]">
                            {adminAcc.name}
                          </p>
                          {isSelf && (
                            <span className="rounded-full bg-[#C9A24D]/25 px-2 py-0.5 text-[10px] font-bold text-[#8B671B]">
                              You
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate font-mono text-xs text-[#6D6A64]">
                          {adminAcc.email}
                        </p>
                        <p className="font-mono text-xs text-[#6D6A64]">
                          {adminAcc.phone || 'No mobile linked'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          adminAcc.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {adminAcc.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px]">
                      {adminAcc.emailVerified && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Email Verified
                        </span>
                      )}
                      <span className="rounded-full bg-white px-2 py-0.5 font-medium text-[#6D6A64] border border-[#141413]/10">
                        Added {new Date(adminAcc.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#141413]/10 pt-3">
                      <button
                        type="button"
                        onClick={() => setEditingAdmin({ ...adminAcc, newPassword: '' })}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#141413]/15 bg-white px-3 py-1.5 text-[11px] font-semibold hover:bg-stone"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit / Reset Password
                      </button>
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => handleToggleAdminActive(adminAcc)}
                        title={
                          isSelf
                            ? 'You cannot deactivate your own active session'
                            : adminAcc.isActive
                            ? 'Deactivate this admin account'
                            : 'Activate this admin account'
                        }
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                          adminAcc.isActive
                            ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {adminAcc.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB: Photographers & Applications */}
      {tab === 'photographers' && (
        <div className="mt-6 space-y-6">
          {/* Admin-Controlled Create Photographer Account */}
          <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
                  <UserPlus className="h-4 w-4 text-[#C9A24D]" />
                  Create Photographer Account
                </h3>
                <p className="mt-0.5 text-xs text-[#6D6A64]">
                  Generate a unique Photographer ID and single-use temporary password. Photographers cannot self-register.
                </p>
              </div>
            </div>

            {issuedCredentials && (
              <div className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-emerald-900">
                      Single-Use Credentials Issued for {issuedCredentials.name} ({issuedCredentials.studioName})
                    </p>
                    <p className="mt-1 font-mono">
                      Photographer ID: <strong className="select-all">{issuedCredentials.photographerId}</strong>
                      {'  '}•{'  '}
                      Temporary Password: <strong className="select-all">{issuedCredentials.temporaryPassword}</strong>
                    </p>
                    <p className="mt-1 text-[11px] text-emerald-800">
                      Copy and share these credentials securely now. The password is stored hashed in MongoDB and cannot be viewed again after dismissing.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(
                          `Photographer ID: ${issuedCredentials.photographerId}\nTemporary Password: ${issuedCredentials.temporaryPassword}`
                        );
                        toast.success('Credentials copied');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedCredentials(null)}
                      className="rounded-xl border border-emerald-400 px-2.5 py-1.5 text-[11px] font-bold"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleCreatePhotographer} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Photographer Full Name *"
                value={photographerForm.name}
                onChange={(e) => setPhotographerForm({ ...photographerForm, name: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Email Address *"
                value={photographerForm.email}
                onChange={(e) => setPhotographerForm({ ...photographerForm, email: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
              />
              <input
                type="tel"
                required
                placeholder="Mobile Number (+919876543210) *"
                value={photographerForm.phone}
                onChange={(e) => setPhotographerForm({ ...photographerForm, phone: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Studio Name *"
                value={photographerForm.studioName}
                onChange={(e) => setPhotographerForm({ ...photographerForm, studioName: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Photographer ID (auto if blank)"
                  value={photographerForm.photographerId}
                  onChange={(e) =>
                    setPhotographerForm({
                      ...photographerForm,
                      photographerId: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-xs uppercase"
                />
                <button
                  type="button"
                  onClick={handleGeneratePhotographerId}
                  disabled={generatingId}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#141413]/20 bg-white px-3 py-2 text-[11px] font-bold hover:border-[#C9A24D]"
                >
                  <RefreshCw className={`h-3 w-3 ${generatingId ? 'animate-spin' : ''}`} />
                  Generate ID
                </button>
              </div>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showTempPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    placeholder="Temporary Password (min 8 chars) *"
                    value={photographerForm.temporaryPassword}
                    onChange={(e) =>
                      setPhotographerForm({
                        ...photographerForm,
                        temporaryPassword: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 pr-8 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTempPassword((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-[#6D6A64]"
                  >
                    {showTempPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateTempPassword}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#141413]/20 bg-white px-3 py-2 text-[11px] font-bold hover:border-[#C9A24D]"
                >
                  <KeyRound className="h-3 w-3 text-[#C9A24D]" />
                  Auto
                </button>
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                <button
                  type="submit"
                  disabled={creatingPhotographer}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#141413] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#2A2926] disabled:opacity-60"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {creatingPhotographer ? 'Creating Account...' : 'Create Photographer Account'}
                </button>
              </div>
            </form>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#141413]/10 bg-white p-4 sm:flex-row sm:items-center">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: `All (${photographerCounts.total})` },
                { id: 'pending', label: `Pending (${photographerCounts.pending})` },
                { id: 'approved', label: `Approved (${photographerCounts.approved})` },
                { id: 'rejected', label: `Rejected (${photographerCounts.rejected})` },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setPhotographerFilter(f.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    photographerFilter === f.id
                      ? 'bg-[#141413] text-[#E6CC8F]'
                      : 'bg-[#FAF8F5] text-[#6D6A64] hover:text-[#141413]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={photographerSearch}
              onChange={(e) => setPhotographerSearch(e.target.value)}
              placeholder="Search ID, name, studio, city, email..."
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-xs outline-none focus:border-[#C9A24D] sm:w-72"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {photographers
              .filter((p) => {
                if (photographerFilter !== 'all' && (p.approvalStatus || 'approved') !== photographerFilter) {
                  return false;
                }
                const q = photographerSearch.trim().toLowerCase();
                if (!q) return true;
                return [p.photographerId, p.name, p.studioName, p.email, p.phone, p.location]
                  .filter(Boolean)
                  .some((v) => v.toLowerCase().includes(q));
              })
              .map((p) => {
                const status = p.approvalStatus || 'approved';
                return (
                  <div
                    key={p._id}
                    className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#141413]/10 bg-[#FAF8F5]">
                          {p.profilePhotoUrl ? (
                            <img
                              src={resolveMediaUrl(p.profilePhotoUrl)}
                              alt={p.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Camera className="h-6 w-6 text-[#C9A24D]" />
                          )}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-display text-lg font-bold text-[#141413]">
                              {p.name}
                            </h4>
                            {p.photographerId && (
                              <span className="rounded-md bg-[#141413] px-2 py-0.5 font-mono text-[10px] font-bold text-[#E6CC8F]">
                                {p.photographerId}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[#9A7424]">
                            {p.studioName || 'Independent Studio'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#6D6A64]">
                            {p.location || 'Location not set'}
                            {p.experience ? ` • ${p.experience}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            p.isActive !== false
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {p.isActive !== false ? 'Active' : 'Deactivated'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            p.mustChangePassword
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-stone text-[#6D6A64]'
                          }`}
                        >
                          {p.mustChangePassword ? 'Temp Password Pending' : 'Password Set'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1 rounded-2xl bg-[#FAF8F5] p-3 text-xs">
                      <p className="font-mono text-[11px] text-[#141413]">
                        {p.email || '—'} {p.emailVerified ? '✓' : ''}
                      </p>
                      <p className="font-mono text-[11px] text-[#6D6A64]">
                        {p.phone || '—'} {p.phoneVerified ? '✓' : ''}
                      </p>
                      {p.portfolioUrl && (
                        <a
                          href={p.portfolioUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#141413] underline decoration-[#C9A24D]"
                        >
                          <Globe className="h-3 w-3 text-[#C9A24D]" />
                          {p.portfolioUrl}
                        </a>
                      )}
                      {status === 'rejected' && p.rejectionReason && (
                        <p className="pt-1 text-[11px] text-red-700">
                          Reason: {p.rejectionReason}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#141413]/10 pt-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedProfile(p)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#141413]/15 px-3 py-1.5 text-xs font-semibold text-[#141413] hover:bg-stone"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingPhotographer({ ...p, newTemporaryPassword: '' })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-[#141413]/15 px-3 py-1.5 text-xs font-semibold text-[#141413] hover:bg-stone"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleTogglePhotographerActive(p)}
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold ${
                            p.isActive !== false
                              ? 'border border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                              : 'bg-emerald-700 text-white hover:bg-emerald-800'
                          }`}
                        >
                          {p.isActive !== false ? 'Deactivate' : 'Activate'}
                        </button>
                        {status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleReviewPhotographer(p, 'approved')}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* TAB: All Events */}
      {tab === 'events' && (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {events.map((ev) => (
            <div
              key={ev._id}
              className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#C9A24D]">
                    {ev.category} • {ev.status}
                  </span>
                  <h4 className="font-display text-lg font-bold text-[#141413]">{ev.title}</h4>
                  <p className="text-xs text-[#6D6A64]">
                    By {ev.createdBy?.name} • {ev.photoCount} photos ({formatBytes(ev.totalBytes)})
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-[#141413]/10 pt-3">
                <Link
                  to={ev.sharePath}
                  target="_blank"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#141413] hover:text-[#C9A24D]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Gallery
                </Link>
                <button
                  onClick={() => handleDeleteEvent(ev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB: Users & Photographers */}
      {tab === 'users' && (
        <div className="mt-6 space-y-6">
          <form
            onSubmit={handleCreateUser}
            className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
              <UserPlus className="h-4 w-4 text-[#C9A24D]" />
              Create Photographer / Admin / Guest Account
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <input
                type="email"
                required
                placeholder="Email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <input
                type="tel"
                placeholder="Mobile (+91...)"
                value={newUser.phone}
                onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              >
                <option value="photographer">Photographer</option>
                <option value="admin">Admin</option>
                <option value="guest">Guest</option>
              </select>
              <input
                type="text"
                placeholder="Studio Name (optional)"
                value={newUser.studioName}
                onChange={(e) => setNewUser({ ...newUser, studioName: e.target.value })}
                className="rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={creatingUser}
                className="rounded-xl bg-[#141413] px-4 py-2 text-xs font-bold text-white hover:bg-[#2A2926]"
              >
                {creatingUser ? 'Creating...' : 'Create User'}
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#141413]/10 text-[#6D6A64]">
                  <th className="pb-3 font-semibold">Name & Studio</th>
                  <th className="pb-3 font-semibold">Email / Mobile</th>
                  <th className="pb-3 font-semibold">Role</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141413]/5">
                {users.map((u) => (
                  <tr key={u._id}>
                    <td className="py-3">
                      <p className="font-semibold text-[#141413]">{u.name}</p>
                      {u.studioName && <p className="text-[11px] text-[#6D6A64]">{u.studioName}</p>}
                    </td>
                    <td className="py-3 font-mono">
                      <p>{u.email || u.phone || '—'}</p>
                      {u.email && u.phone && (
                        <p className="text-[11px] text-[#6D6A64]">{u.phone}</p>
                      )}
                    </td>
                    <td className="py-3">
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u._id, e.target.value)}
                        className="rounded-lg border border-[#141413]/15 bg-[#FAF8F5] px-2 py-1 text-xs font-semibold"
                      >
                        <option value="admin">admin</option>
                        <option value="photographer">photographer</option>
                        <option value="guest">guest</option>
                      </select>
                    </td>
                    <td className="py-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                          <AlertTriangle className="h-3.5 w-3.5" /> Suspended
                        </span>
                      )}
                      {u.role === 'photographer' && (
                        <p className="mt-0.5 text-[10px] font-bold uppercase text-[#9A7424]">
                          App: {u.approvalStatus || 'approved'}
                        </p>
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedProfile(u)}
                          className="rounded-lg border border-[#141413]/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-stone"
                        >
                          Details
                        </button>
                        <button
                          onClick={() => handleToggleUserStatus(u)}
                          className="rounded-lg border border-[#141413]/15 px-3 py-1 text-[11px] font-semibold hover:bg-stone"
                        >
                          {u.isActive ? 'Suspend' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: All Photos */}
      {tab === 'photos' && (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {photos.map((p) => (
            <div
              key={p._id}
              className="group relative aspect-square overflow-hidden rounded-2xl border border-[#141413]/10 bg-white"
            >
              <img
                src={resolveMediaUrl(p.thumbUrl)}
                alt={p.originalName}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/75 p-2 text-[10px] text-white">
                <span className="truncate">{p.eventId?.title || p.album}</span>
                <button
                  onClick={() => handleDeletePhoto(p)}
                  className="ml-1 rounded bg-red-600 p-1 text-white"
                  title="Delete photo"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Registration Details Modal */}
      {selectedProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#141413]/10 bg-[#FAF8F5]">
                  {selectedProfile.profilePhotoUrl ? (
                    <img
                      src={resolveMediaUrl(selectedProfile.profilePhotoUrl)}
                      alt={selectedProfile.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="h-7 w-7 text-[#C9A24D]" />
                  )}
                </div>
                <div>
                  <span className="rounded-full bg-[#C9A24D]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#9A7424]">
                    {selectedProfile.role}
                    {selectedProfile.role === 'photographer'
                      ? ` • ${selectedProfile.approvalStatus || 'approved'}`
                      : ''}
                  </span>
                  <h3 className="mt-1 font-display text-2xl font-bold text-[#141413]">
                    {selectedProfile.name}
                  </h3>
                  {selectedProfile.studioName && (
                    <p className="text-xs font-semibold text-[#6D6A64]">
                      {selectedProfile.studioName}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProfile(null)}
                className="rounded-xl p-1.5 text-[#6D6A64] hover:bg-stone"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-2.5 rounded-2xl bg-[#FAF8F5] p-4 text-xs">
              {selectedProfile.photographerId && (
                <p>
                  <span className="font-semibold text-[#6D6A64]">Photographer ID:</span>{' '}
                  <span className="font-mono font-bold">{selectedProfile.photographerId}</span>
                </p>
              )}
              <p>
                <span className="font-semibold text-[#6D6A64]">Email:</span>{' '}
                <span className="font-mono">{selectedProfile.email || '—'}</span>{' '}
                {selectedProfile.emailVerified && (
                  <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    Verified
                  </span>
                )}
              </p>
              <p>
                <span className="font-semibold text-[#6D6A64]">Mobile:</span>{' '}
                <span className="font-mono">{selectedProfile.phone || '—'}</span>{' '}
                {selectedProfile.phoneVerified && (
                  <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    Verified
                  </span>
                )}
              </p>
              {selectedProfile.location && (
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#C9A24D]" />
                  <span className="font-semibold text-[#6D6A64]">Location:</span>{' '}
                  {selectedProfile.location}
                </p>
              )}
              {selectedProfile.experience && (
                <p className="flex items-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5 text-[#C9A24D]" />
                  <span className="font-semibold text-[#6D6A64]">Experience:</span>{' '}
                  {selectedProfile.experience}
                </p>
              )}
              {selectedProfile.portfolioUrl && (
                <p className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 text-[#C9A24D]" />
                  <span className="font-semibold text-[#6D6A64]">Portfolio:</span>{' '}
                  <a
                    href={selectedProfile.portfolioUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#141413] underline decoration-[#C9A24D]"
                  >
                    {selectedProfile.portfolioUrl}
                  </a>
                </p>
              )}
              <p>
                <span className="font-semibold text-[#6D6A64]">Registered:</span>{' '}
                {selectedProfile.createdAt
                  ? new Date(selectedProfile.createdAt).toLocaleString()
                  : '—'}
              </p>
              {selectedProfile.rejectionReason && (
                <p className="text-red-700">
                  <span className="font-semibold">Rejection Reason:</span>{' '}
                  {selectedProfile.rejectionReason}
                </p>
              )}
            </div>

            {selectedProfile.role === 'photographer' && (
              <div className="mt-5 flex justify-end gap-2">
                {selectedProfile.approvalStatus !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => handleReviewPhotographer(selectedProfile, 'approved')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve Photographer
                  </button>
                )}
                {selectedProfile.approvalStatus !== 'rejected' && (
                  <button
                    type="button"
                    onClick={() => handleReviewPhotographer(selectedProfile, 'rejected')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                  >
                    <XCircle className="h-4 w-4" />
                    Reject Application
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Edit Photographer Modal */}
      {editingPhotographer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold text-[#141413]">
                Edit Photographer Account
              </h3>
              <button
                type="button"
                onClick={() => setEditingPhotographer(null)}
                className="rounded-xl p-1.5 text-[#6D6A64] hover:bg-stone"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSavePhotographerEdit} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editingPhotographer.name}
                    onChange={(e) =>
                      setEditingPhotographer({ ...editingPhotographer, name: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Studio Name</label>
                  <input
                    type="text"
                    required
                    value={editingPhotographer.studioName || ''}
                    onChange={(e) =>
                      setEditingPhotographer({ ...editingPhotographer, studioName: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Email</label>
                  <input
                    type="email"
                    required
                    value={editingPhotographer.email || ''}
                    onChange={(e) =>
                      setEditingPhotographer({ ...editingPhotographer, email: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Mobile</label>
                  <input
                    type="tel"
                    value={editingPhotographer.phone || ''}
                    onChange={(e) =>
                      setEditingPhotographer({ ...editingPhotographer, phone: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Photographer ID</label>
                  <input
                    type="text"
                    value={editingPhotographer.photographerId || ''}
                    onChange={(e) =>
                      setEditingPhotographer({
                        ...editingPhotographer,
                        photographerId: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Location</label>
                  <input
                    type="text"
                    value={editingPhotographer.location || ''}
                    onChange={(e) =>
                      setEditingPhotographer({ ...editingPhotographer, location: e.target.value })
                    }
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-semibold">
                  Issue New Single-Use Temporary Password (optional)
                </label>
                <input
                  type="text"
                  minLength={8}
                  placeholder="Leave blank to keep existing password"
                  value={editingPhotographer.newTemporaryPassword || ''}
                  onChange={(e) =>
                    setEditingPhotographer({
                      ...editingPhotographer,
                      newTemporaryPassword: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPhotographer(null)}
                  className="rounded-xl border border-[#141413]/15 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPhotographerEdit}
                  className="rounded-xl bg-[#141413] px-5 py-2 font-bold text-white"
                >
                  {savingPhotographerEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Admin Modal */}
      {editingAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold text-[#141413]">
                Edit Administrator Account
              </h3>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="rounded-xl p-1.5 text-[#6D6A64] hover:bg-stone"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminEdit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">Unique Admin Name</label>
                <input
                  type="text"
                  required
                  value={editingAdmin.name}
                  onChange={(e) => setEditingAdmin({ ...editingAdmin, name: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold">Email</label>
                  <input
                    type="email"
                    required
                    value={editingAdmin.email}
                    onChange={(e) => setEditingAdmin({ ...editingAdmin, email: e.target.value })}
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">Mobile Number</label>
                  <input
                    type="tel"
                    required
                    value={editingAdmin.phone || ''}
                    onChange={(e) => setEditingAdmin({ ...editingAdmin, phone: e.target.value })}
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">
                  Set New Password (optional — min 8 chars)
                </label>
                <input
                  type="password"
                  minLength={8}
                  placeholder="Leave blank to keep existing password"
                  value={editingAdmin.newPassword || ''}
                  onChange={(e) =>
                    setEditingAdmin({ ...editingAdmin, newPassword: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAdmin(null)}
                  className="rounded-xl border border-[#141413]/15 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdminEdit}
                  className="rounded-xl bg-[#141413] px-5 py-2 font-bold text-white disabled:opacity-50"
                >
                  {savingAdminEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

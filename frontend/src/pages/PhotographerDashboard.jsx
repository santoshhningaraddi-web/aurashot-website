import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Camera,
  QrCode,
  Usb,
  Upload,
  Settings,
  ExternalLink,
  Trash2,
  Star,
  Sparkles,
  Calendar,
  MapPin,
  Images,
  HardDrive,
  X,
  MessageCircle,
  Lock,
  Smartphone,
  UserCheck,
  KeyRound,
  Globe,
  Briefcase,
  CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, resolveMediaUrl, createSocketConnection, formatBytes, getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { normalizeImageUpload } from '../utils/mediaHelpers';
import QrPosterModal from '../components/QrPosterModal';
import DslrAgentPanel from '../components/DslrAgentPanel';
import ConnectMobileCameraPanel from '../components/ConnectMobileCameraPanel';

export default function PhotographerDashboard() {
  const { user, updateProfile, updateProfilePhoto, changePasswordAndRefresh } = useAuth();
  const [studioSection, setStudioSection] = useState('events'); // 'events' | 'profile'
  const [events, setEvents] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('gallery'); // 'gallery' | 'dslr' | 'settings'
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [qrEventId, setQrEventId] = useState(null);

  // Upload state
  const [uploadAlbum, setUploadAlbum] = useState('Highlights');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [reindexing, setReindexing] = useState(false);

  // Create event form state
  const [form, setForm] = useState({
    title: '',
    category: 'wedding',
    date: new Date().toISOString().slice(0, 10),
    location: '',
    description: '',
    accessMode: 'public_link',
    accessPin: '',
    galleryVisibility: 'full_gallery',
    allowGuestDownloads: true,
    allowFaceMatching: true,
  });
  const [coverFile, setCoverFile] = useState(null);
  const [creating, setCreating] = useState(false);
  const createInFlightRef = useRef(false);

  // Edit settings state
  const [editSettings, setEditSettings] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Photographer Profile, Portfolio & Password state
  const [profileForm, setProfileForm] = useState({
    name: '',
    email: '',
    phone: '',
    studioName: '',
    location: '',
    experience: '',
    portfolioUrl: '',
    bio: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    if (user) {
      setProfileForm({
        name: user.name || '',
        email: user.email || '',
        phone: user.phone || '',
        studioName: user.studioName || '',
        location: user.location || '',
        experience: user.experience || '',
        portfolioUrl: user.portfolioUrl || '',
        bio: user.bio || '',
      });
    }
  }, [user]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      setSavingProfile(true);
      await updateProfile(profileForm);
      toast.success('Profile & portfolio details saved');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update profile'));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingAvatar(true);
      await updateProfilePhoto(file);
      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not upload profile photo'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwdForm.newPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    try {
      setSavingPwd(true);
      await changePasswordAndRefresh(pwdForm);
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Password updated successfully');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to change password'));
    } finally {
      setSavingPwd(false);
    }
  };

  const loadEvents = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/events');
      const list = res.data.events || [];
      setEvents(list);
      setSelectedEvent((prev) => {
        if (prev) {
          const updated = list.find((e) => e._id === prev._id);
          if (updated) return updated;
        }
        return list[0] || null;
      });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const loadEventPhotos = useCallback(async (eventId) => {
    if (!eventId) return;
    try {
      const res = await api.get(`/events/${eventId}/photos?limit=80`);
      setPhotos(res.data.photos || []);
    } catch {
      setPhotos([]);
    }
  }, []);

  useEffect(() => {
    if (selectedEvent) {
      loadEventPhotos(selectedEvent._id);
      setEditSettings({
        title: selectedEvent.title,
        location: selectedEvent.location,
        description: selectedEvent.description || '',
        status: selectedEvent.status,
        accessMode: selectedEvent.accessMode,
        accessPin: selectedEvent.accessPin || '',
        galleryVisibility: selectedEvent.galleryVisibility,
        allowGuestDownloads: selectedEvent.allowGuestDownloads,
        allowFaceMatching: selectedEvent.allowFaceMatching,
      });
    }
  }, [selectedEvent, loadEventPhotos]);

  // Real-time socket updates for selected event
  useEffect(() => {
    if (!selectedEvent?._id) return;
    const socket = createSocketConnection();
    socket.emit('join:event', { eventId: selectedEvent._id });
    socket.on('photo:added', (payload) => {
      if (payload.eventId !== selectedEvent._id) return;
      setPhotos((prev) =>
        prev.some((p) => p._id === payload.photo._id) ? prev : [payload.photo, ...prev]
      );
      setEvents((prev) =>
        prev.map((e) =>
          e._id === selectedEvent._id ? { ...e, photoCount: (e.photoCount || 0) + 1 } : e
        )
      );
    });
    return () => socket.disconnect();
  }, [selectedEvent?._id]);

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    try {
      setCreating(true);
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, String(v)));
      if (coverFile) {
        const normalizedCover = await normalizeImageUpload(coverFile, { maxDimension: 2048, quality: 0.9 });
        fd.append('cover', normalizedCover || coverFile);
      }

      const res = await api.post('/events', fd);
      const created = res.data.event;
      toast.success(`Event "${created.title}" created!`);
      setShowCreateModal(false);
      setCoverFile(null);
      setForm({
        title: '',
        category: 'wedding',
        date: new Date().toISOString().slice(0, 10),
        location: '',
        description: '',
        accessMode: 'public_link',
        accessPin: '',
        galleryVisibility: 'full_gallery',
        allowGuestDownloads: true,
        allowFaceMatching: true,
      });
      setEvents((prev) =>
        prev.some((ev) => ev._id === created._id) ? prev : [created, ...prev]
      );
      setSelectedEvent(created);
      await loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to create event');
    } finally {
      createInFlightRef.current = false;
      setCreating(false);
    }
  };

  const handleManualUpload = async (fileList) => {
    if (!selectedEvent || !fileList?.length) return;
    try {
      setUploading(true);
      setUploadProgress(0);
      const rawFiles = Array.from(fileList).slice(0, 20);
      const normalizedFiles = await Promise.all(
        rawFiles.map((f) => normalizeImageUpload(f, { maxDimension: 3072, quality: 0.9 }))
      );
      const fd = new FormData();
      normalizedFiles.forEach((f, idx) => fd.append('photos', f || rawFiles[idx]));
      fd.append('album', uploadAlbum || 'Highlights');

      const res = await api.post(`/events/${selectedEvent._id}/photos`, fd, {
        onUploadProgress: (evt) => {
          if (evt.total) setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
        },
      });
      toast.success(`Uploaded ${res.data.uploadedCount} photos!`);
      await loadEventPhotos(selectedEvent._id);
      await loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Photo upload failed');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleToggleFeatured = async (photo) => {
    try {
      const res = await api.patch(`/events/${selectedEvent._id}/photos/${photo._id}`, {
        isFeatured: !photo.isFeatured,
      });
      setPhotos((prev) => prev.map((p) => (p._id === photo._id ? res.data.photo : p)));
    } catch {
      toast.error('Could not update photo');
    }
  };

  const handleDeletePhoto = async (photoId) => {
    try {
      await api.delete(`/events/${selectedEvent._id}/photos/${photoId}`);
      setPhotos((prev) => prev.filter((p) => p._id !== photoId));
      toast.success('Photo removed');
      loadEvents();
    } catch {
      toast.error('Failed to delete photo');
    }
  };

  const handleReindexAi = async () => {
    try {
      setReindexing(true);
      const res = await api.post(`/events/${selectedEvent._id}/photos/reindex-ai`);
      toast.success(`AI face indexing completed for ${res.data.processed} photos`);
      loadEventPhotos(selectedEvent._id);
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI reindex failed');
    } finally {
      setReindexing(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      const res = await api.patch(`/events/${selectedEvent._id}`, editSettings);
      setSelectedEvent(res.data.event);
      await loadEvents();
      toast.success('Event settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!window.confirm(`Permanently delete "${selectedEvent.title}" and all its photos?`)) return;
    try {
      await api.delete(`/events/${selectedEvent._id}`);
      toast.success('Event deleted');
      setSelectedEvent(null);
      await loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete event');
    }
  };

  const totalPhotosAll = events.reduce((acc, e) => acc + (e.photoCount || 0), 0);
  const totalBytesAll = events.reduce((acc, e) => acc + (e.totalBytes || 0), 0);
  const liveCount = events.filter((e) => e.status === 'live').length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header & KPIs */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Photographer Studio
            </p>
            {user?.photographerId && (
              <span className="rounded-full bg-[#141413] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#E6CC8F]">
                ID: {user.photographerId}
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                user?.isActive !== false
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {user?.isActive !== false ? 'Active' : 'Deactivated'}
            </span>
          </div>
          <h1 className="mt-1 font-display text-3xl font-bold text-[#141413]">
            Events, Galleries & DSLR Tether
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() =>
              setStudioSection((s) => (s === 'events' ? 'profile' : 'events'))
            }
            className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold transition ${
              studioSection === 'profile'
                ? 'border-[#141413] bg-[#C9A24D]/20 text-[#141413]'
                : 'border-[#141413]/15 bg-white text-[#141413] hover:border-[#C9A24D]'
            }`}
          >
            <UserCheck className="h-4 w-4 text-[#C9A24D]" />
            {studioSection === 'profile' ? 'Back to Events Studio' : 'Profile, Portfolio & Password'}
          </button>
          <button
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#141413] px-5 py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#2A2926]"
          >
            <Plus className="h-4 w-4 text-[#C9A24D]" />
            Create Event
          </button>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Total Events', value: events.length, icon: Calendar },
          { label: 'Live Galleries', value: liveCount, icon: Sparkles },
          { label: 'Delivered Photos', value: totalPhotosAll, icon: Images },
          { label: 'Cloud Storage', value: formatBytes(totalBytesAll), icon: HardDrive },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#6D6A64]">{card.label}</span>
              <card.icon className="h-4 w-4 text-[#C9A24D]" />
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-[#141413]">{card.value}</p>
          </div>
        ))}
      </div>

      {studioSection === 'profile' ? (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Profile Overview & Account Status + Password */}
          <div className="space-y-6 lg:col-span-5">
            <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#141413]/10 bg-[#FAF8F5]">
                  {user?.profilePhotoUrl ? (
                    <img
                      src={resolveMediaUrl(user.profilePhotoUrl)}
                      alt={user.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Camera className="h-7 w-7 text-[#C9A24D]" />
                  )}
                </div>
                <div>
                  <h2 className="font-display text-2xl font-bold text-[#141413]">{user?.name}</h2>
                  <p className="text-xs font-semibold text-[#9A7424]">
                    {user?.studioName || 'AuraShot Studio'}
                  </p>
                  {user?.photographerId && (
                    <p className="mt-1 font-mono text-xs font-bold text-[#141413]">
                      ID: {user.photographerId}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#141413]/10 pt-4">
                <div className="text-xs">
                  <span className="font-semibold text-[#6D6A64]">Account Status:</span>{' '}
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-800">
                    {user?.isActive !== false ? 'Active' : 'Deactivated'} • {user?.approvalStatus || 'approved'}
                  </span>
                </div>
                <label className="cursor-pointer rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#141413] hover:border-[#C9A24D]">
                  {uploadingAvatar ? 'Uploading...' : 'Update Photo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <form
              onSubmit={handleChangePassword}
              className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm space-y-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
                <KeyRound className="h-4 w-4 text-[#C9A24D]" />
                Change Account Password
              </h3>
              <div>
                <label className="mb-1 block text-xs font-semibold">Current Password</label>
                <input
                  type="password"
                  required
                  value={pwdForm.currentPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.newPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwdForm.confirmPassword}
                  onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingPwd}
                className="w-full rounded-xl bg-[#141413] py-2.5 text-xs font-bold text-white hover:bg-[#2A2926] disabled:opacity-60"
              >
                {savingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </div>

          {/* Right: Portfolio & Photography Details */}
          <form
            onSubmit={handleSaveProfile}
            className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm space-y-4 lg:col-span-7"
          >
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
              <Briefcase className="h-4 w-4 text-[#C9A24D]" />
              Manage Portfolio & Studio Details
            </h3>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Full Name</label>
                <input
                  type="text"
                  required
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Studio Name</label>
                <input
                  type="text"
                  value={profileForm.studioName}
                  onChange={(e) => setProfileForm({ ...profileForm, studioName: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Email Address</label>
                <input
                  type="email"
                  value={profileForm.email}
                  onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Mobile Number</label>
                <input
                  type="tel"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  placeholder="+919876543210"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Studio Location</label>
                <input
                  type="text"
                  value={profileForm.location}
                  onChange={(e) => setProfileForm({ ...profileForm, location: e.target.value })}
                  placeholder="Jaipur, India"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Photography Experience</label>
                <input
                  type="text"
                  value={profileForm.experience}
                  onChange={(e) => setProfileForm({ ...profileForm, experience: e.target.value })}
                  placeholder="8 years — Luxury Weddings & Events"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Portfolio Website URL</label>
              <div className="relative">
                <Globe className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#C9A24D]" />
                <input
                  type="url"
                  value={profileForm.portfolioUrl}
                  onChange={(e) => setProfileForm({ ...profileForm, portfolioUrl: e.target.value })}
                  placeholder="https://yourstudio.com/portfolio"
                  className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] py-2 pl-9 pr-3.5 text-sm"
                />
              </div>
              {profileForm.portfolioUrl && (
                <a
                  href={profileForm.portfolioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A7424] hover:underline"
                >
                  Open Portfolio Link
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">Photography Bio & Specialties</label>
              <textarea
                rows={4}
                value={profileForm.bio}
                onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                placeholder="Share your camera gear, signature lighting style, and event specialties..."
                className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="rounded-xl bg-[#141413] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#2A2926] disabled:opacity-60"
            >
              {savingProfile ? 'Saving Details...' : 'Save Profile & Portfolio Details'}
            </button>
          </form>
        </div>
      ) : (
        <>
      {/* Main Split Workspace */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Sidebar: Events List */}
        <div className="space-y-3 lg:col-span-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#6D6A64]">
            Your Events ({events.length})
          </h2>
          {loading ? (
            <div className="h-48 animate-pulse rounded-2xl bg-stone" />
          ) : events.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#141413]/15 bg-white p-8 text-center">
              <Camera className="mx-auto h-8 w-8 text-[#C9A24D]" />
              <p className="mt-2 text-sm font-semibold">No events yet</p>
              <button
                onClick={() => setShowCreateModal(true)}
                className="mt-3 rounded-xl bg-[#141413] px-4 py-2 text-xs font-semibold text-white"
              >
                Create First Event
              </button>
            </div>
          ) : (
            events.map((ev) => {
              const active = selectedEvent?._id === ev._id;
              return (
                <button
                  key={ev._id}
                  onClick={() => setSelectedEvent(ev)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-[#C9A24D] bg-[#141413] text-white shadow-md'
                      : 'border-[#141413]/10 bg-white text-[#141413] hover:border-[#C9A24D]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-display text-lg font-bold leading-snug">{ev.title}</p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        ev.status === 'live'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-stone text-[#6D6A64]'
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>
                  <p className={`mt-1 text-xs ${active ? 'text-white/70' : 'text-[#6D6A64]'}`}>
                    {new Date(ev.date).toLocaleDateString()} • {ev.location}
                  </p>
                  <div className="mt-2.5 flex items-center gap-3 text-[11px]">
                    <span className={active ? 'text-[#E6CC8F]' : 'text-[#A37F33] font-semibold'}>
                      {ev.photoCount || 0} photos
                    </span>
                    {ev.accessMode === 'pin_protected' && (
                      <span className="inline-flex items-center gap-1 opacity-80">
                        <Lock className="h-3 w-3" /> PIN: {ev.accessPin}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Workspace: Selected Event */}
        <div className="lg:col-span-8">
          {!selectedEvent ? (
            <div className="flex h-72 items-center justify-center rounded-3xl border border-[#141413]/10 bg-white text-sm text-[#6D6A64]">
              Select or create an event to manage galleries and DSLR upload agents.
            </div>
          ) : (
            <div className="space-y-6">
              {/* Selected Event Action Bar */}
              <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#141413]">
                      {selectedEvent.title}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-[#6D6A64]">
                      <MapPin className="h-3.5 w-3.5 text-[#C9A24D]" />
                      {selectedEvent.location}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setQrEventId(selectedEvent._id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-3.5 py-2 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F]"
                    >
                      <QrCode className="h-4 w-4" />
                      Event QR Poster
                    </button>
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `View live event photos from ${selectedEvent.title}! 📸\n${selectedEvent.shareUrl}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2 text-xs font-bold text-black hover:bg-[#20BD5A]"
                    >
                      <MessageCircle className="h-4 w-4" />
                      WhatsApp
                    </a>
                    <Link
                      to={selectedEvent.sharePath}
                      target="_blank"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 px-3.5 py-2 text-xs font-semibold text-[#141413] hover:bg-stone"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Guest View
                    </Link>
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="mt-5 flex flex-wrap gap-2 border-t border-[#141413]/10 pt-4">
                  {[
                    { id: 'gallery', label: 'Gallery & Upload', icon: Upload },
                    { id: 'dslr', label: 'DSLR Live Agent', icon: Usb },
                    { id: 'mobile', label: 'Connect Mobile Camera', icon: Smartphone },
                    { id: 'settings', label: 'Event Settings', icon: Settings },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                        activeTab === tab.id
                          ? 'bg-[#141413] text-white'
                          : 'bg-stone text-[#141413] hover:bg-[#141413]/10'
                      }`}
                    >
                      <tab.icon className="h-3.5 w-3.5 text-[#C9A24D]" />
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* TAB 1: Gallery & Manual Upload */}
              {activeTab === 'gallery' && (
                <div className="space-y-6">
                  <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold uppercase tracking-wider">
                          Upload Photographs
                        </h3>
                        <p className="text-xs text-[#6D6A64]">
                          Drag & drop or choose up to 20 high-res JPEG/PNG/WEBP files per batch.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={uploadAlbum}
                          onChange={(e) => setUploadAlbum(e.target.value)}
                          placeholder="Album name"
                          className="w-36 rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3 py-2 text-xs outline-none focus:border-[#C9A24D]"
                        />
                        <button
                          onClick={handleReindexAi}
                          disabled={reindexing}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 px-3 py-2 text-xs font-semibold hover:bg-stone"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[#C9A24D]" />
                          {reindexing ? 'Indexing...' : 'Re-Index AI Faces'}
                        </button>
                      </div>
                    </div>

                    <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#C9A24D]/50 bg-[#FAF8F5] p-8 text-center transition hover:border-[#C9A24D] hover:bg-[#F5F0E6]">
                      <Upload className="h-8 w-8 text-[#C9A24D]" />
                      <span className="mt-2 text-sm font-semibold text-[#141413]">
                        {uploading ? `Uploading... ${uploadProgress}%` : 'Click to select event photos'}
                      </span>
                      <span className="mt-0.5 text-xs text-[#6D6A64]">
                        EXIF camera data & AI face vectors are extracted automatically
                      </span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        disabled={uploading}
                        onChange={(e) => handleManualUpload(e.target.files)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {/* Photo Grid */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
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
                        <div className="absolute left-2 top-2 flex gap-1">
                          {p.source === 'dslr_agent' && (
                            <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              DSLR
                            </span>
                          )}
                          {p.source === 'mobile_camera' && (
                            <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                              Mobile
                            </span>
                          )}
                          {p.aiProcessed && (
                            <span className="rounded-full bg-black/75 px-2 py-0.5 text-[10px] text-[#E6CC8F]">
                              {p.faceCount} faces
                            </span>
                          )}
                        </div>
                        <div className="absolute right-2 top-2 flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                          <button
                            onClick={() => handleToggleFeatured(p)}
                            className={`rounded-lg p-1.5 backdrop-blur-sm ${
                              p.isFeatured ? 'bg-[#C9A24D] text-[#141413]' : 'bg-black/65 text-white'
                            }`}
                            title="Toggle featured"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeletePhoto(p._id)}
                            className="rounded-lg bg-red-600/90 p-1.5 text-white"
                            title="Delete photo"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 2: DSLR Live Agent */}
              {activeTab === 'dslr' && (
                <DslrAgentPanel
                  event={selectedEvent}
                  onPhotoDelivered={() => loadEventPhotos(selectedEvent._id)}
                />
              )}

              {/* TAB 3: Connect Mobile Camera */}
              {activeTab === 'mobile' && (
                <ConnectMobileCameraPanel
                  event={selectedEvent}
                  onPhotoDelivered={() => loadEventPhotos(selectedEvent._id)}
                />
              )}

              {/* TAB 3: Event Settings */}
              {activeTab === 'settings' && editSettings && (
                <form
                  onSubmit={handleSaveSettings}
                  className="space-y-4 rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm"
                >
                  <h3 className="text-sm font-bold uppercase tracking-wider">Event Settings</h3>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Event Name</label>
                      <input
                        type="text"
                        value={editSettings.title}
                        onChange={(e) => setEditSettings({ ...editSettings, title: e.target.value })}
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Location</label>
                      <input
                        type="text"
                        value={editSettings.location}
                        onChange={(e) =>
                          setEditSettings({ ...editSettings, location: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Status</label>
                      <select
                        value={editSettings.status}
                        onChange={(e) => setEditSettings({ ...editSettings, status: e.target.value })}
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                      >
                        <option value="live">Live (Accessible)</option>
                        <option value="draft">Draft (Hidden)</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Guest Access Mode</label>
                      <select
                        value={editSettings.accessMode}
                        onChange={(e) =>
                          setEditSettings({ ...editSettings, accessMode: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                      >
                        <option value="public_link">Public Event / QR Link</option>
                        <option value="pin_protected">PIN Protected</option>
                      </select>
                    </div>
                    {editSettings.accessMode === 'pin_protected' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold">Access PIN</label>
                        <input
                          type="text"
                          value={editSettings.accessPin}
                          onChange={(e) =>
                            setEditSettings({ ...editSettings, accessPin: e.target.value })
                          }
                          className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-sm"
                        />
                      </div>
                    )}
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Gallery Visibility</label>
                      <select
                        value={editSettings.galleryVisibility}
                        onChange={(e) =>
                          setEditSettings({ ...editSettings, galleryVisibility: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                      >
                        <option value="full_gallery">Full Event Gallery</option>
                        <option value="ai_matched_only">AI Face-Matched Only (Max Privacy)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-6 pt-2 text-xs font-semibold">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={editSettings.allowGuestDownloads}
                        onChange={(e) =>
                          setEditSettings({
                            ...editSettings,
                            allowGuestDownloads: e.target.checked,
                          })
                        }
                        className="accent-[#C9A24D]"
                      />
                      Allow Guest Downloads
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={editSettings.allowFaceMatching}
                        onChange={(e) =>
                          setEditSettings({
                            ...editSettings,
                            allowFaceMatching: e.target.checked,
                          })
                        }
                        className="accent-[#C9A24D]"
                      />
                      Enable AI Selfie Matching
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#141413]/10 pt-4">
                    <button
                      type="button"
                      onClick={handleDeleteEvent}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete Event
                    </button>
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="rounded-xl bg-[#141413] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#2A2926]"
                    >
                      {savingSettings ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Create Event Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-[#FAF8F5] p-6 shadow-2xl sm:p-8">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-bold">Create New Event</h3>
              <button
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl p-2 hover:bg-[#141413]/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateEvent} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold">Event Title</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g., Rohan & Priya Sangeet Night"
                  className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                  >
                    <option value="wedding">Wedding</option>
                    <option value="reception">Reception</option>
                    <option value="birthday">Birthday</option>
                    <option value="family">Family Function</option>
                    <option value="portraits">Portraits</option>
                    <option value="college">College Event</option>
                    <option value="corporate">Corporate</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Event Date</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Location / Venue</label>
                <input
                  type="text"
                  required
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="e.g., Rambagh Palace, Jaipur"
                  className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Short welcome note for event guests..."
                  className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Access Security</label>
                  <select
                    value={form.accessMode}
                    onChange={(e) => setForm({ ...form, accessMode: e.target.value })}
                    className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 text-sm"
                  >
                    <option value="public_link">Public Link / QR Code</option>
                    <option value="pin_protected">PIN Protected</option>
                  </select>
                </div>
                {form.accessMode === 'pin_protected' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Event PIN (optional)</label>
                    <input
                      type="text"
                      value={form.accessPin}
                      onChange={(e) => setForm({ ...form, accessPin: e.target.value })}
                      placeholder="Auto-generated if blank"
                      className="w-full rounded-xl border border-[#141413]/15 bg-white px-3.5 py-2.5 font-mono text-sm"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Event Cover Image</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                  className="max-w-full text-xs file:mr-3 file:rounded-xl file:border-0 file:bg-stone file:px-3 file:py-2 file:text-xs file:font-semibold"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="w-full rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white hover:bg-[#2A2926] disabled:opacity-50"
              >
                {creating ? 'Creating Event...' : 'Create Event & Generate QR'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* QR Poster Modal */}
      {qrEventId && <QrPosterModal eventId={qrEventId} onClose={() => setQrEventId(null)} />}
        </>
      )}
    </div>
  );
}

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  Camera,
  Lock,
  Sparkles,
  Search,
  LayoutGrid,
  Columns3,
  Download,
  CheckSquare,
  Square,
  MessageCircle,
  Trash2,
  RefreshCw,
  ShieldCheck,
  Upload,
  MapPin,
  Calendar,
  Share2,
  ScanFace,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, resolveMediaUrl, createSocketConnection } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PhotoLightbox from '../components/PhotoLightbox';
import { normalizeImageUpload, triggerBlobDownload, downloadRemoteMedia } from '../utils/mediaHelpers';

export default function EventGalleryPage() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const qrKey = searchParams.get('k') || '';
  const sharedPhotoId = searchParams.get('photo') || '';
  const shareToken = searchParams.get('share') || '';
  const initialTab = searchParams.get('tab') === 'ai' ? 'ai' : 'all';

  const { user } = useAuth();

  const [event, setEvent] = useState(null);
  const [requiresPin, setRequiresPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [eventAccessToken, setEventAccessToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [activeTab, setActiveTab] = useState(initialTab); // 'all' | 'ai'
  const [layout, setLayout] = useState('masonry'); // 'masonry' | 'grid'
  const [photos, setPhotos] = useState([]);
  const [aiRestricted, setAiRestricted] = useState(false);
  const [albumFilter, setAlbumFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [selectedIds, setSelectedIds] = useState(new Set());
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  // AI Face Matching State
  const [aiProfile, setAiProfile] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [selfieFile, setSelfieFile] = useState(null);
  const [matching, setMatching] = useState(false);
  const hasAiProfileRef = useRef(false);
  const loadMyFaceProfileRef = useRef(null);

  const loadEventAccess = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const res = await api.get(`/events/access/${slug}`, {
        params: qrKey ? { k: qrKey } : {},
      });
      setEvent(res.data.event);
      setRequiresPin(Boolean(res.data.requiresPin));
      if (res.data.eventAccessToken) {
        setEventAccessToken(res.data.eventAccessToken);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Could not load event gallery');
    } finally {
      setLoading(false);
    }
  }, [slug, qrKey]);

  useEffect(() => {
    loadEventAccess();
  }, [loadEventAccess]);

  const loadPhotos = useCallback(async () => {
    if (!event || requiresPin) return;
    try {
      const params = {
        album: albumFilter,
        source: sourceFilter,
        search: search || undefined,
        k: qrKey || undefined,
      };
      if (sharedPhotoId && shareToken) {
        params.photoId = sharedPhotoId;
        params.share = shareToken;
      }
      const res = await api.get(`/events/${event._id}/photos`, {
        params,
        headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
      });
      setPhotos(res.data.photos || []);
      setAiRestricted(Boolean(res.data.aiRestricted));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load event photos');
    }
  }, [event, requiresPin, albumFilter, sourceFilter, search, qrKey, eventAccessToken, sharedPhotoId, shareToken]);

  useEffect(() => {
    loadPhotos();
  }, [loadPhotos]);

  const loadMyFaceProfile = useCallback(async () => {
    if (!event || !user || requiresPin) return;
    try {
      setAiLoading(true);
      const res = await api.get(`/events/${event._id}/face-match/me`);
      setAiProfile(res.data);
    } catch {
      setAiProfile(null);
    } finally {
      setAiLoading(false);
    }
  }, [event, user, requiresPin]);

  useEffect(() => {
    hasAiProfileRef.current = Boolean(aiProfile?.hasProfile);
  }, [aiProfile?.hasProfile]);

  useEffect(() => {
    loadMyFaceProfileRef.current = loadMyFaceProfile;
  }, [loadMyFaceProfile]);

  useEffect(() => {
    loadMyFaceProfile();
  }, [loadMyFaceProfile]);

  // Real-time live gallery & AI face-index updates
  useEffect(() => {
    if (!event?._id || requiresPin) return;
    const socket = createSocketConnection();
    socket.emit('join:event', { eventId: event._id });

    socket.on('photo:added', (payload) => {
      if (payload.eventId !== event._id || aiRestricted) return;
      setPhotos((prev) => {
        if (prev.some((p) => p._id === payload.photo._id)) return prev;
        return [payload.photo, ...prev];
      });
      toast.success(`New live photo added: ${payload.photo.originalName}`);
    });

    socket.on('photo:deleted', (payload) => {
      if (payload.eventId !== event._id) return;
      setPhotos((prev) => prev.filter((p) => p._id !== payload.photoId));
    });

    socket.on('photo:ai-indexed', (payload) => {
      if (payload.eventId !== event._id) return;
      if (hasAiProfileRef.current) {
        loadMyFaceProfileRef.current?.();
      }
    });

    return () => socket.disconnect();
  }, [event?._id, requiresPin, aiRestricted]);

  const handlePinVerify = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post(`/events/access/${slug}/verify-pin`, { pin: pinInput });
      setEvent(res.data.event);
      setRequiresPin(false);
      setEventAccessToken(res.data.eventAccessToken);
      toast.success('Event unlocked!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Incorrect PIN');
    }
  };

  const handleSelfieSubmit = async (e) => {
    e.preventDefault();
    if (!consentChecked) return toast.error('Please tick the biometric consent checkbox first');
    if (!selfieFile) return toast.error('Please select or capture a selfie photo');

    const form = new FormData();
    form.append('selfie', selfieFile);
    form.append('consent', 'true');
    if (qrKey) form.append('k', qrKey);

    try {
      setMatching(true);
      const res = await api.post(`/events/${event._id}/face-match/selfie`, form, {
        headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
      });
      setAiProfile(res.data);
      setActiveTab('ai');
      if (res.data.stats?.totalEventPhotos === 0) {
        toast(`No photos uploaded to ${event.title} yet.`);
      } else {
        toast.success(`Found ${res.data.matchedCount} matching photos for you!`);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Face matching failed');
    } finally {
      setMatching(false);
    }
  };

  const handleRematch = async () => {
    try {
      setMatching(true);
      const res = await api.post(
        `/events/${event._id}/face-match/rematch`,
        qrKey ? { k: qrKey } : {},
        {
          headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
        }
      );
      setAiProfile(res.data);
      toast.success(`Refreshed: ${res.data.matchedCount} matching photos found!`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not refresh matches');
    } finally {
      setMatching(false);
    }
  };

  const handleDeleteFaceData = async () => {
    if (!window.confirm('Permanently delete your selfie and AI facial vector data for this event?')) {
      return;
    }
    try {
      await api.delete(`/events/${event._id}/face-match/me`);
      setAiProfile({ hasProfile: false, matchedPhotos: [] });
      setSelfieFile(null);
      setConsentChecked(false);
      toast.success('Your biometric data has been permanently deleted');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to delete face data');
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleDownloadZip = async () => {
    if (selectedIds.size === 0) return;
    try {
      setDownloadingZip(true);
      const res = await api.post(
        `/events/${event._id}/photos/download-zip`,
        { photoIds: Array.from(selectedIds) },
        {
          responseType: 'blob',
          headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
          params: qrKey ? { k: qrKey } : {},
        }
      );
      triggerBlobDownload(res.data, `${event.slug}-selected-photos.zip`);
      toast.success(`Downloaded ${selectedIds.size} photos as ZIP`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Bulk download failed');
    } finally {
      setDownloadingZip(false);
    }
  };

  const shareEventWhatsApp = () => {
    const url = event?.shareUrl || window.location.href;
    const msg = `View & download photos from ${event.title} 📸\n${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const displayedPhotos = activeTab === 'ai' ? aiProfile?.matchedPhotos || [] : photos;

  if (loading) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <Camera className="mx-auto h-12 w-12 text-[#C9A24D]" />
        <h2 className="mt-4 font-display text-2xl font-bold">{errorMsg}</h2>
        <Link
          to="/"
          className="mt-6 inline-block rounded-xl bg-[#141413] px-5 py-2.5 text-sm font-semibold text-white"
        >
          Back to Home
        </Link>
      </div>
    );
  }

  if (requiresPin) {
    return (
      <div className="mx-auto flex min-h-[75vh] max-w-md items-center px-4">
        <form
          onSubmit={handlePinVerify}
          className="w-full rounded-3xl border border-[#141413]/10 bg-white p-8 text-center shadow-xl"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#141413] text-[#C9A24D]">
            <Lock className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-2xl font-bold">{event.title}</h2>
          <p className="mt-1 text-xs text-[#6D6A64]">
            This private gallery requires an Event Access PIN.
          </p>
          <input
            type="text"
            required
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Enter Event PIN"
            className="mt-5 w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-3 text-center font-mono text-lg tracking-widest outline-none focus:border-[#C9A24D]"
          />
          <button
            type="submit"
            className="mt-4 w-full rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white hover:bg-[#2A2926]"
          >
            Unlock Gallery
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24">
      {/* Event Hero Banner */}
      <section className="relative overflow-hidden bg-[#141413] text-white">
        {event.coverUrl && (
          <img
            src={resolveMediaUrl(event.coverUrl)}
            alt={event.title}
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#141413] via-[#141413]/70 to-transparent" />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <span className="inline-block rounded-full bg-[#C9A24D]/20 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-[#E6CC8F]">
                {event.category} • {event.status}
              </span>
              <h1 className="mt-3 font-display text-3xl font-bold sm:text-5xl">{event.title}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-white/75 sm:text-sm">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-[#C9A24D]" />
                  {new Date(event.date).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </span>
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#C9A24D]" />
                  {event.location}
                </span>
                {event.createdBy?.studioName && (
                  <span>Captured by {event.createdBy.studioName}</span>
                )}
              </div>
              {event.description && (
                <p className="mt-3 max-w-2xl text-sm text-white/75">{event.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {event.allowFaceMatching && (
                <Link
                  to={`/e/${slug}/scan${qrKey ? `?k=${qrKey}` : ''}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#C9A24D] px-4 py-2.5 text-xs font-bold text-[#141413] shadow-md transition hover:bg-[#E6CC8F]"
                >
                  <ScanFace className="h-4 w-4" />
                  Find My Photos
                </Link>
              )}
              <button
                onClick={shareEventWhatsApp}
                className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-bold text-black transition hover:bg-[#20BD5A]"
              >
                <MessageCircle className="h-4 w-4" />
                Share on WhatsApp
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(window.location.href);
                  toast.success('Gallery link copied!');
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
              >
                <Share2 className="h-4 w-4" />
                Copy Gallery Link
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Gallery Controls & Tabs */}
      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 border-b border-[#141413]/10 pb-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setActiveTab('all')}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === 'all'
                  ? 'bg-[#141413] text-white'
                  : 'bg-stone text-[#141413] hover:bg-[#141413]/10'
              }`}
            >
              Event Gallery ({photos.length})
            </button>
            {event.allowFaceMatching && (
              <button
                onClick={() => setActiveTab('ai')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  activeTab === 'ai'
                    ? 'bg-[#C9A24D] text-[#141413]'
                    : 'bg-stone text-[#141413] hover:bg-[#C9A24D]/20'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                My Photos (AI Match)
                {aiProfile?.hasProfile && (
                  <span className="ml-1 rounded-full bg-[#141413] px-2 py-0.5 text-[10px] text-white">
                    {aiProfile.matchedPhotos?.length || 0}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5 lg:w-auto">
            <div className="relative min-w-0 flex-1 sm:flex-initial">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#6D6A64]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tags, camera..."
                className="w-full rounded-xl border border-[#141413]/15 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#C9A24D] sm:w-52"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-xl border border-[#141413]/15 bg-white px-3 py-2 text-xs font-medium outline-none"
            >
              <option value="all">All Sources</option>
              <option value="dslr_agent">DSLR Live Feed</option>
              <option value="mobile_camera">Mobile Camera Live</option>
              <option value="web">Studio Upload</option>
            </select>

            <div className="flex rounded-xl border border-[#141413]/15 bg-white p-0.5">
              <button
                onClick={() => setLayout('masonry')}
                className={`rounded-lg p-1.5 ${layout === 'masonry' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'}`}
                title="Masonry view"
              >
                <Columns3 className="h-4 w-4" />
              </button>
              <button
                onClick={() => setLayout('grid')}
                className={`rounded-lg p-1.5 ${layout === 'grid' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'}`}
                title="Grid view"
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Album Pills */}
        {activeTab === 'all' && event.albums?.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {['All', ...event.albums].map((alb) => (
              <button
                key={alb}
                onClick={() => setAlbumFilter(alb)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  albumFilter === alb
                    ? 'bg-[#141413] text-[#E6CC8F]'
                    : 'border border-[#141413]/10 bg-white text-[#6D6A64] hover:border-[#C9A24D]'
                }`}
              >
                {alb}
              </button>
            ))}
          </div>
        )}

        {/* AI Face Matching Tab Panel */}
        {activeTab === 'ai' && (
          <div className="mt-6 rounded-3xl border border-[#C9A24D]/30 bg-white p-6 shadow-sm">
            {!user ? (
              <div className="text-center py-6">
                <ShieldCheck className="mx-auto h-10 w-10 text-[#C9A24D]" />
                <h3 className="mt-3 font-display text-2xl font-bold">
                  Sign in to keep your AI gallery strictly private
                </h3>
                <p className="mx-auto mt-1 max-w-md text-sm text-[#6D6A64]">
                  To protect guest biometric privacy and ensure no one else can view your selfie matches,
                  please sign in or create a free guest account.
                </p>
                <Link
                  to="/auth"
                  state={{ from: { pathname: `/e/${slug}${qrKey ? `?k=${qrKey}` : ''}` } }}
                  className="mt-4 inline-block rounded-2xl bg-[#141413] px-6 py-2.5 text-sm font-bold text-white"
                >
                  Sign In as Guest
                </Link>
              </div>
            ) : aiLoading ? (
              <p className="py-6 text-center text-sm text-[#6D6A64]">Loading your AI profile...</p>
            ) : (
              <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
                <div className="max-w-xl">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Consent-First • Private to {user.name} Only
                  </div>
                  <h3 className="mt-2 font-display text-2xl font-bold">
                    AI Selfie Photo Finder
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#6D6A64]">
                    Upload a clear front-facing selfie or open the live camera Face Scanner. Our
                    isolated AI engine extracts your 128-D face embedding and finds every photo of
                    you in this event. You can delete your selfie and biometric vector anytime.
                  </p>
                  <Link
                    to={`/e/${slug}/scan${qrKey ? `?k=${qrKey}` : ''}`}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2 text-xs font-bold text-[#E6CC8F] hover:bg-[#2A2926]"
                  >
                    <ScanFace className="h-4 w-4" />
                    Open Live Camera Face Scanner
                  </Link>
                </div>

                {aiProfile?.hasProfile ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      onClick={handleRematch}
                      disabled={matching}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2A2926]"
                    >
                      <RefreshCw className={`h-4 w-4 ${matching ? 'animate-spin' : ''}`} />
                      {matching ? 'Scanning...' : 'Scan New Live Photos'}
                    </button>
                    <button
                      onClick={handleDeleteFaceData}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete My Face Data
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSelfieSubmit} className="space-y-3">
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#141413]">
                      <input
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                        className="mt-0.5 rounded border-[#141413]/30 accent-[#C9A24D]"
                      />
                      <span>
                        I consent to temporary biometric face feature extraction for matching my photos
                        in this event.
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          setSelfieFile(f ? await normalizeImageUpload(f, { maxDimension: 1600, quality: 0.9 }) : null);
                        }}
                        className="max-w-full text-xs file:mr-3 file:rounded-xl file:border-0 file:bg-stone file:px-3 file:py-2 file:text-xs file:font-semibold"
                      />
                      <button
                        type="submit"
                        disabled={matching}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-5 py-2.5 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F] disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" />
                        {matching ? 'Matching Faces...' : 'Find My Photos'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        )}

        {/* Photos Grid / Masonry */}
        <div className="mt-6">
          {aiRestricted && activeTab === 'all' ? (
            <div className="rounded-3xl border border-[#C9A24D]/30 bg-white p-10 text-center">
              <Lock className="mx-auto h-10 w-10 text-[#C9A24D]" />
              <h3 className="mt-3 font-display text-2xl font-bold">
                Private AI-Matched Gallery Mode
              </h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-[#6D6A64]">
                The photographer configured this event so guests only view photos matching their own
                selfie. Switch to "Find My Photos (AI Selfie)" to unlock your personal collection.
              </p>
              <button
                onClick={() => setActiveTab('ai')}
                className="mt-4 rounded-xl bg-[#C9A24D] px-5 py-2.5 text-xs font-bold text-[#141413]"
              >
                Open AI Selfie Finder
              </button>
            </div>
          ) : displayedPhotos.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#141413]/15 bg-white p-14 text-center">
              <Camera className="mx-auto h-10 w-10 text-[#C9A24D]" />
              <p className="mt-3 font-display text-xl font-semibold">No photos to show yet</p>
              <p className="mt-1 text-xs text-[#6D6A64]">
                {activeTab === 'ai'
                  ? aiProfile?.hasProfile
                    ? 'No matching photos found yet. Tap "Re-scan New Photos" above as new live photos arrive.'
                    : 'Upload your selfie above to discover your matching event photographs.'
                  : 'Photos captured by the photographer will appear here live.'}
              </p>
            </div>
          ) : (
            <div
              className={
                layout === 'masonry'
                  ? 'masonry-grid'
                  : 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4'
              }
            >
              {displayedPhotos.map((photo, idx) => {
                const isSelected = selectedIds.has(photo._id);
                return (
                  <div
                    key={photo._id}
                    className={`group relative overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                      layout === 'masonry' ? 'masonry-item' : 'aspect-[4/5]'
                    } ${isSelected ? 'border-[#C9A24D] ring-2 ring-[#C9A24D]' : 'border-[#141413]/10'}`}
                  >
                    <img
                      src={resolveMediaUrl(photo.thumbUrl)}
                      alt={photo.originalName}
                      loading={activeTab === 'ai' ? 'eager' : 'lazy'}
                      decoding="async"
                      onClick={() => setLightboxIndex(idx)}
                      className={`w-full cursor-pointer object-cover transition duration-500 group-hover:scale-[1.03] ${
                        layout === 'grid' ? 'h-full' : 'h-auto'
                      }`}
                    />

                    {/* Top badges */}
                    <div className="pointer-events-none absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                      {photo.source === 'dslr_agent' && (
                        <span className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-sm">
                          DSLR Live
                        </span>
                      )}
                      {photo.source === 'mobile_camera' && (
                        <span className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-sky-300 backdrop-blur-sm">
                          Mobile Live
                        </span>
                      )}
                      {photo.similarity != null && (
                        <span className="rounded-full bg-[#C9A24D] px-2 py-0.5 text-[10px] font-bold text-[#141413]">
                          {photo.similarity}% match
                        </span>
                      )}
                    </div>

                    {/* Multi-select toggle */}
                    <button
                      type="button"
                      onClick={() => toggleSelect(photo._id)}
                      className="absolute right-2.5 top-2.5 rounded-lg bg-black/55 p-1.5 text-white backdrop-blur-sm transition hover:bg-black/80"
                      aria-label="Select photo"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#E6CC8F]" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>

                    {/* Footer Actions (always accessible on touch devices, hover-reveal on desktop) */}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2.5 opacity-100 transition sm:p-3 sm:opacity-0 sm:group-hover:opacity-100">
                      <span className="truncate text-[11px] font-medium text-white/90">
                        {photo.album}
                      </span>
                      {event.allowGuestDownloads && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            downloadRemoteMedia(
                              resolveMediaUrl(photo.downloadUrl),
                              photo.originalName || 'aurashot-photo.jpg'
                            );
                          }}
                          className="pointer-events-auto rounded-lg bg-white/90 p-1.5 text-[#141413] hover:bg-[#E6CC8F]"
                          title="Download photo"
                          aria-label={`Download ${photo.originalName}`}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bulk Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C9A24D]/40 bg-[#141413] px-4 py-3 text-white shadow-2xl sm:w-auto sm:px-5">
          <span className="text-xs font-semibold">
            {selectedIds.size} photo{selectedIds.size > 1 ? 's' : ''} selected
          </span>
          {event.allowGuestDownloads && (
            <button
              onClick={handleDownloadZip}
              disabled={downloadingZip}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-4 py-2 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {downloadingZip ? 'Preparing ZIP...' : 'Download ZIP'}
            </button>
          )}
          <button
            onClick={() => setSelectedIds(new Set())}
            className="text-xs text-white/70 hover:text-white"
          >
            Clear
          </button>
        </div>
      )}

      {/* Lightbox */}
      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={displayedPhotos}
          activeIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={(idx) => setLightboxIndex(idx)}
          eventId={event._id}
          allowDownload={event.allowGuestDownloads}
        />
      )}
    </div>
  );
}

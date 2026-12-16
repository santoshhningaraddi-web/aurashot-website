import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Camera,
  Download,
  ScanFace,
  KeyRound,
  Settings,
  Calendar,
  MapPin,
  Images,
  Sparkles,
  Lock,
  ArrowRight,
  Phone,
  Mail,
  Archive,
  CheckCircle2,
  Eye,
} from 'lucide-react';
import { api, resolveMediaUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PhotoLightbox from '../components/PhotoLightbox';
import { downloadRemoteMedia, triggerBlobDownload } from '../utils/mediaHelpers';

const CATEGORY_TABS = [
  { id: 'all', label: 'All Galleries' },
  { id: 'wedding', label: 'Wedding' },
  { id: 'birthday', label: 'Birthday' },
  { id: 'family', label: 'Family' },
  { id: 'events', label: 'Events' },
  { id: 'portraits', label: 'Portraits' },
];

function matchesTab(category, tab) {
  if (tab === 'all') return true;
  if (tab === 'events') {
    return ['reception', 'college', 'corporate', 'other', 'events'].includes(category);
  }
  return category === tab;
}

export default function UserDashboardPage() {
  const { user } = useAuth();
  const [matchedCollections, setMatchedCollections] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('all');
  const [lightboxState, setLightboxState] = useState(null);
  const [downloadingZipEventId, setDownloadingZipEventId] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get('/events/guest/dashboard')
      .then((res) => {
        if (!active) return;
        setMatchedCollections(res.data.matchedCollections || []);
        setEvents(res.data.events || []);
      })
      .catch((err) => {
        if (!active) return;
        toast.error(err.response?.data?.error || 'Could not load your event photos');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const totalMatchedPhotos = matchedCollections.reduce(
    (sum, item) => sum + (item.photos?.length || 0),
    0
  );

  const filteredEvents = events.filter((ev) => matchesTab(ev.category, activeCategory));

  const handleDownloadMatchedZip = async (collection) => {
    const ev = collection.event;
    if (!ev?._id || !collection.photos?.length) return;
    setDownloadingZipEventId(ev._id);
    try {
      const res = await api.post(
        `/events/${ev._id}/photos/download-zip?k=${encodeURIComponent(ev.qrToken || '')}`,
        { photoIds: collection.photos.map((p) => p._id) },
        { responseType: 'blob' }
      );
      triggerBlobDownload(res.data, `${ev.slug}-my-photos.zip`);
      toast.success(`Downloaded ${collection.photos.length} matched photos as ZIP`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'ZIP download failed');
    } finally {
      setDownloadingZipEventId('');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Guest Welcome & Account Summary Card */}
      <div className="rounded-3xl border border-[#141413]/10 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#C9A24D]/40 bg-[#FAF8F5] px-3.5 py-1 text-[11px] font-bold uppercase tracking-widest text-[#A37F33]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#C9A24D]" />
              Event Guest Dashboard
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
              Welcome, {user?.name || 'Guest'}
            </h1>
            <p className="mt-1.5 text-sm text-[#6D6A64]">
              Browse your event galleries, view your AI-matched portraits, and download high-resolution keepsakes.
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-xs text-[#6D6A64]">
              {user?.phone && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3 py-1 font-medium text-[#141413]">
                  <Phone className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {user.phone}
                </span>
              )}
              {user?.email && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF8F5] px-3 py-1 font-medium text-[#141413]">
                  <Mail className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {user.email}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link
              to="/face-scanner"
              className="inline-flex items-center gap-2 rounded-2xl bg-[#141413] px-5 py-3 text-xs font-bold text-[#E6CC8F] shadow-sm transition hover:bg-[#2A2926]"
            >
              <ScanFace className="h-4 w-4" />
              Find My Photos (AI Selfie)
            </Link>
            <Link
              to="/forgot-password"
              className="inline-flex items-center gap-2 rounded-2xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-3 text-xs font-bold text-[#141413] transition hover:border-[#C9A24D]"
            >
              <KeyRound className="h-4 w-4 text-[#C9A24D]" />
              Phone OTP Password Reset
            </Link>
            <Link
              to="/settings"
              className="inline-flex items-center gap-2 rounded-2xl border border-[#141413]/15 bg-white px-4 py-3 text-xs font-bold text-[#141413] transition hover:border-[#C9A24D]"
            >
              <Settings className="h-4 w-4 text-[#C9A24D]" />
              Account Settings
            </Link>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#141413]/10 pt-5 sm:grid-cols-4">
          <div className="rounded-2xl bg-[#FAF8F5] p-4">
            <p className="text-xs font-semibold text-[#6D6A64]">AI Matched Events</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#141413]">
              {matchedCollections.length}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F5] p-4">
            <p className="text-xs font-semibold text-[#6D6A64]">My Matched Photos</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#141413]">
              {totalMatchedPhotos}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F5] p-4">
            <p className="text-xs font-semibold text-[#6D6A64]">Live Public Events</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#141413]">
              {events.filter((e) => e.accessMode === 'public_link').length}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F5] p-4">
            <p className="text-xs font-semibold text-[#6D6A64]">Total Live Galleries</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#141413]">
              {events.length}
            </p>
          </div>
        </div>
      </div>

      {/* Section 1: My AI-Matched Event Collections */}
      <section className="mt-10">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Personal AI Collections
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#141413] sm:text-3xl">
              My Matched Event Photos
            </h2>
          </div>
          <Link
            to="/face-scanner"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#A37F33] hover:text-[#141413]"
          >
            Scan a New Event Selfie <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
            {[1, 2].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-3xl bg-stone" />
            ))}
          </div>
        ) : matchedCollections.length === 0 ? (
          <div className="mt-5 rounded-3xl border border-[#141413]/10 bg-white p-8 text-center">
            <ScanFace className="mx-auto h-10 w-10 text-[#C9A24D]" />
            <h3 className="mt-3 font-display text-xl font-bold text-[#141413]">
              No AI-matched photos saved yet
            </h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-[#6D6A64]">
              Scan an event QR code or use the AI Face Scanner to automatically gather every portrait of you into this dashboard.
            </p>
            <Link
              to="/face-scanner"
              className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-5 py-2.5 text-xs font-bold text-[#141413] shadow-sm transition hover:bg-[#E6CC8F]"
            >
              <Sparkles className="h-4 w-4" />
              Open AI Face Scanner
            </Link>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {matchedCollections.map((collection) => {
              const ev = collection.event;
              const eventPath =
                ev.accessMode === 'pin_protected'
                  ? `/e/${ev.slug}`
                  : `/e/${ev.slug}?k=${ev.qrToken}`;

              return (
                <div
                  key={ev._id}
                  className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6"
                >
                  <div className="flex flex-col justify-between gap-4 border-b border-[#141413]/10 pb-4 sm:flex-row sm:items-center">
                    <div>
                      <span className="inline-block rounded-full bg-[#C9A24D]/15 px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#A37F33]">
                        {ev.category}
                      </span>
                      <h3 className="mt-1.5 font-display text-xl font-bold text-[#141413]">
                        {ev.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#6D6A64]">
                        {ev.location} • {collection.matchedCount} photos matched
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ev.allowGuestDownloads !== false && collection.photos.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleDownloadMatchedZip(collection)}
                          disabled={downloadingZipEventId === ev._id}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-4 py-2 text-xs font-bold text-[#141413] transition hover:bg-[#E6CC8F]"
                        >
                          <Archive className="h-4 w-4" />
                          {downloadingZipEventId === ev._id ? 'Zipping...' : 'Download All ZIP'}
                        </button>
                      )}
                      <Link
                        to={eventPath}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#2A2926]"
                      >
                        Open Event Gallery
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>

                  {collection.photos.length === 0 ? (
                    <p className="mt-4 text-xs text-[#6D6A64]">
                      Your selfie profile is registered for this event — check back as new DSLR photos upload.
                    </p>
                  ) : (
                    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                      {collection.photos.map((photo, index) => (
                        <div
                          key={photo._id}
                          className="group relative overflow-hidden rounded-2xl border border-[#141413]/10 bg-[#141413]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxState({
                                photos: collection.photos,
                                index,
                                eventId: ev._id,
                                allowDownload: ev.allowGuestDownloads !== false,
                              })
                            }
                            className="block h-44 w-full overflow-hidden"
                          >
                            <img
                              src={resolveMediaUrl(photo.thumbUrl || photo.previewUrl)}
                              alt={photo.originalName}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                            />
                          </button>
                          {photo.similarity != null && (
                            <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 font-mono text-[10px] font-bold text-[#E6CC8F]">
                              {Math.round(photo.similarity * 100)}% Match
                            </span>
                          )}
                          {ev.allowGuestDownloads !== false && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadRemoteMedia(
                                  resolveMediaUrl(photo.downloadUrl),
                                  photo.originalName || 'aurashot-photo.jpg'
                                )
                              }
                              aria-label={`Download ${photo.originalName}`}
                              className="absolute bottom-2 right-2 rounded-full bg-[#C9A24D] p-2 text-[#141413] shadow-md transition hover:bg-[#E6CC8F]"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Available Event Galleries */}
      <section className="mt-12">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Event Photography Access
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#141413] sm:text-3xl">
              Live Event Galleries
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategory(tab.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  activeCategory === tab.id
                    ? 'bg-[#141413] text-[#E6CC8F]'
                    : 'border border-[#141413]/15 bg-white text-[#141413] hover:border-[#C9A24D]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-64 animate-pulse rounded-3xl bg-stone" />
            ))}
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-[#141413]/10 bg-white p-10 text-center">
            <Camera className="mx-auto h-9 w-9 text-[#C9A24D]" />
            <p className="mt-3 font-display text-lg font-bold text-[#141413]">
              No live event galleries in this category
            </p>
            <p className="mt-1 text-xs text-[#6D6A64]">
              Scan a QR code shared by your photographer or select All Galleries above.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredEvents.map((ev) => {
              const eventPath =
                ev.accessMode === 'pin_protected'
                  ? `/e/${ev.slug}`
                  : `/e/${ev.slug}?k=${ev.qrToken}`;

              return (
                <div
                  key={ev._id}
                  className="flex flex-col justify-between overflow-hidden rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-xl"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#141413] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#E6CC8F]">
                        {ev.accessMode === 'pin_protected' && <Lock className="h-3 w-3" />}
                        {ev.category}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6D6A64]">
                        <Images className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {ev.photoCount || 0} photos
                      </span>
                    </div>

                    <h3 className="mt-3 font-display text-xl font-bold text-[#141413]">{ev.title}</h3>
                    <div className="mt-2 space-y-1 text-xs text-[#6D6A64]">
                      <p className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {new Date(ev.date).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {ev.location}
                      </p>
                    </div>

                    {/* Preview thumbnails when open full gallery */}
                    {ev.previewPhotos?.length > 0 ? (
                      <div className="mt-4 grid grid-cols-4 gap-1.5">
                        {ev.previewPhotos.map((photo, idx) => (
                          <div
                            key={photo._id}
                            className="group relative h-16 overflow-hidden rounded-xl bg-[#141413]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxState({
                                  photos: ev.previewPhotos,
                                  index: idx,
                                  eventId: ev._id,
                                  allowDownload: ev.allowGuestDownloads !== false,
                                })
                              }
                              className="block h-full w-full"
                              aria-label={`View ${photo.originalName}`}
                            >
                              <img
                                src={resolveMediaUrl(photo.thumbUrl || photo.previewUrl)}
                                alt={photo.originalName}
                                loading="lazy"
                                className="h-full w-full object-cover transition group-hover:scale-110"
                              />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-4 rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] px-3.5 py-3 text-[11px] text-[#6D6A64]">
                        {ev.accessMode === 'pin_protected'
                          ? 'Protected by Event PIN / Venue QR code. Open gallery to unlock.'
                          : ev.galleryVisibility === 'ai_matched_only'
                          ? 'Private AI Selfie mode enabled — scan your face to unlock your portraits.'
                          : 'Open gallery to explore photos.'}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center gap-2 border-t border-[#141413]/10 pt-4">
                    <Link
                      to={eventPath}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#2A2926]"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#C9A24D]" />
                      {ev.accessMode === 'pin_protected' ? 'Unlock / View Gallery' : 'View & Download'}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          activeIndex={lightboxState.index}
          eventId={lightboxState.eventId}
          allowDownload={lightboxState.allowDownload}
          onClose={() => setLightboxState(null)}
          onNavigate={(index) =>
            setLightboxState((prev) => (prev ? { ...prev, index } : null))
          }
        />
      )}
    </div>
  );
}

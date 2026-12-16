import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  QrCode,
  Sparkles,
  MessageCircle,
  ArrowRight,
  Usb,
  ShieldCheck,
  Calendar,
  MapPin,
  Images,
  Award,
  CheckCircle2,
  Eye,
  Heart,
  ScanFace,
  Lock,
  Aperture,
  X,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
} from 'lucide-react';
import { api, resolveMediaUrl, createSocketConnection } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PromoSlider from '../components/PromoSlider';

const PROMO_CATEGORIES = [
  {
    id: 'wedding',
    tag: 'Wedding Photography',
    title: 'Royal Weddings & Pheras',
    tagline: 'Instant DSLR delivery with private guest AI face discovery & QR standees.',
    highlight: 'Live Tether + AI Match',
    image: '/images/promo-wedding.webp',
    ctaLabel: 'Explore Events',
    href: '#live-events',
  },
  {
    id: 'birthday',
    tag: 'Birthday Photography',
    title: 'Milestone Birthdays & Soirées',
    tagline: 'Capture candlelit toasts and sparklers with one-tap WhatsApp sharing.',
    highlight: 'Full-Res ZIP Vault',
    image: '/images/promo-birthday.webp',
    ctaLabel: 'Get Started',
    href: '/auth?mode=register',
    isRouterLink: true,
  },
  {
    id: 'reception',
    tag: 'Reception Photography',
    title: 'Grand Ballroom Receptions',
    tagline: 'Stage portraits and dance floor candids synced to phones before midnight.',
    highlight: 'PIN & QR Access Control',
    image: '/images/promo-reception.webp',
    ctaLabel: 'View Gallery',
    href: '#live-events',
  },
  {
    id: 'event',
    tag: 'Event Photography',
    title: 'College Galas & Corporate Events',
    tagline: 'Multi-camera photographer sync for concerts, convocations & summits.',
    highlight: 'Multi-DSLR Ready',
    image: '/images/promo-event.webp',
    ctaLabel: 'Get Started',
    href: '/auth?mode=register',
    isRouterLink: true,
  },
];

const CATEGORY_FALLBACK_IMAGES = {
  wedding: '/images/promo-wedding.webp',
  birthday: '/images/promo-birthday.webp',
  reception: '/images/promo-reception.webp',
  portraits: '/images/portfolio-photographer.webp',
  college: '/images/promo-event.webp',
  corporate: '/images/promo-event.webp',
  family: '/images/promo-wedding.webp',
};

const GALLERY_FILTER_TABS = [
  { id: 'all', label: 'All Moments' },
  { id: 'wedding', label: 'Wedding' },
  { id: 'birthday', label: 'Birthday' },
  { id: 'family', label: 'Family' },
  { id: 'events', label: 'Events' },
  { id: 'portraits', label: 'Portraits' },
];

const CURATED_GALLERY = [
  {
    id: 'curated-wedding-1',
    title: 'Golden Hour Royal Vows',
    category: 'wedding',
    categoryLabel: 'Wedding',
    camera: 'Canon EOS R5 • 50mm f/1.2',
    location: 'Udaipur Palace Courtyard',
    image: '/images/hero-wedding.webp',
  },
  {
    id: 'curated-wedding-2',
    title: 'Bridal Veil & Mandap Glow',
    category: 'wedding',
    categoryLabel: 'Wedding',
    camera: 'Sony A7R V • 85mm f/1.4',
    location: 'Jaipur Heritage Haveli',
    image: '/images/promo-wedding.webp',
  },
  {
    id: 'curated-birthday-1',
    title: 'Candlelight Sparkler Celebration',
    category: 'birthday',
    categoryLabel: 'Birthday',
    camera: 'Nikon Z8 • 35mm f/1.4',
    location: 'Mumbai Sky Lounge',
    image: '/images/promo-birthday.webp',
  },
  {
    id: 'curated-family-1',
    title: 'Three Generations Ballroom Toast',
    category: 'family',
    categoryLabel: 'Family',
    camera: 'Canon EOS R6 II • 24-70mm f/2.8',
    location: 'New Delhi Grand Pavilion',
    image: '/images/promo-reception.webp',
  },
  {
    id: 'curated-events-1',
    title: 'Live Spotlight Stage Gala',
    category: 'events',
    categoryLabel: 'Events',
    camera: 'Sony A9 III • 70-200mm f/2.8',
    location: 'Bengaluru Convention Dome',
    image: '/images/promo-event.webp',
  },
  {
    id: 'curated-portraits-1',
    title: 'Editorial Lens & Studio Portrait',
    category: 'portraits',
    categoryLabel: 'Portraits',
    camera: 'Hasselblad X2D • 90mm f/2.5',
    location: 'AuraShot Signature Studio',
    image: '/images/portfolio-photographer.webp',
  },
];

function matchesGalleryTab(categoryValue, tabId) {
  if (tabId === 'all') return true;
  if (tabId === 'events') {
    return ['reception', 'college', 'corporate', 'other', 'events'].includes(categoryValue);
  }
  return categoryValue === tabId;
}

const PORTFOLIO_SHOWCASE = [
  {
    title: 'Golden Hour Mandap',
    camera: 'Canon EOS R5 • 50mm f/1.2',
    image: '/images/hero-wedding.webp',
  },
  {
    title: 'Ballroom First Dance',
    camera: 'Sony A7 IV • 35mm f/1.4',
    image: '/images/promo-reception.webp',
  },
  {
    title: 'Rooftop Sparkler Toast',
    camera: 'Nikon Z8 • 85mm f/1.4',
    image: '/images/promo-birthday.webp',
  },
];

export default function LandingPage() {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('all');
  const [lightboxIdx, setLightboxIdx] = useState(-1);
  const [lightboxZoom, setLightboxZoom] = useState(false);

  useEffect(() => {
    api
      .get('/events?scope=explore')
      .then((res) => setEvents(res.data.events || []))
      .catch(() => {})
      .finally(() => setLoading(false));

    const socket = createSocketConnection();
    socket.on('event:created', ({ event }) => {
      if (!event?._id || event.status !== 'live') return;
      setEvents((prev) =>
        prev.some((item) => item._id === event._id) ? prev : [event, ...prev]
      );
    });
    socket.on('event:updated', ({ event }) => {
      if (!event?._id) return;
      setEvents((prev) => {
        if (event.status !== 'live') {
          return prev.filter((item) => item._id !== event._id);
        }
        const exists = prev.some((item) => item._id === event._id);
        if (!exists) return [event, ...prev];
        return prev.map((item) => (item._id === event._id ? event : item));
      });
    });
    socket.on('event:deleted', ({ eventId }) => {
      if (!eventId) return;
      setEvents((prev) => prev.filter((item) => item._id !== eventId));
    });

    return () => socket.disconnect();
  }, []);

  const filteredCuratedPhotos = CURATED_GALLERY.filter((item) =>
    matchesGalleryTab(item.category, activeCategory)
  );
  const filteredLiveEvents = events.filter((ev) => matchesGalleryTab(ev.category, activeCategory));
  const activeLightboxPhoto =
    lightboxIdx >= 0 && lightboxIdx < filteredCuratedPhotos.length
      ? filteredCuratedPhotos[lightboxIdx]
      : null;

  const firstLiveGalleryPath =
    events.length > 0
      ? events[0].accessMode === 'pin_protected'
        ? `/e/${events[0].slug}`
        : `/e/${events[0].slug}?k=${events[0].qrToken}`
      : '#live-events';

  return (
    <div className="min-h-screen bg-[#FAF8F5]">
      {/* 1. Full-Screen Cinematic Camera-Themed Hero Section */}
      <section className="relative flex min-h-[calc(100vh-4rem)] items-center overflow-hidden bg-[#121110] text-[#FAF8F5]">
        <img
          src="/images/bg-camera.webp"
          alt="Cinematic 3D DSLR camera and floating gallery frames"
          className="animate-ken-burns absolute inset-0 h-full w-full object-cover object-center opacity-95"
        />
        {/* Luxury editorial dark + champagne gradient overlays preserving crisp 3D camera highlights */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#090908]/88 via-[#121110]/45 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#121110]/90 via-transparent to-black/30" />

        {/* Subtle Animated Camera Aperture Halo & Viewfinder Guides */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-1/2 hidden h-[520px] w-[520px] -translate-y-1/2 rounded-full border border-[#C9A24D]/20 lg:block"
        >
          <div className="animate-aperture-spin absolute inset-6 rounded-full border border-dashed border-[#E6CC8F]/25" />
          <div className="absolute inset-20 rounded-full border border-[#C9A24D]/15" />
        </div>

        <div className="relative mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#C9A24D]/55 bg-black/55 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-[#E6CC8F] backdrop-blur-md">
                <Aperture className="animate-aperture-spin h-3.5 w-3.5 text-[#C9A24D]" />
                Cinematic Studio &amp; Live DSLR Platform
              </div>

              <p className="mt-5 font-display text-4xl font-bold tracking-[0.18em] text-[#E6CC8F] sm:text-5xl lg:text-6xl">
                AURASHOT
              </p>

              <h1 className="mt-2 font-display text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-[3.4rem]">
                Capture Every Moment.{' '}
                <span className="italic text-[#E6CC8F]">Keep It Forever.</span>
              </h1>

              <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#FAF8F5]/85 sm:text-lg">
                Connect your DSLR camera directly to branded QR galleries, organize wedding and
                portrait collections effortlessly, and empower guests with private AI selfie
                matching and instant high-resolution downloads.
              </p>

              {/* Clear Call-to-Action Buttons */}
              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to="/face-scanner"
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-6 py-3.5 text-sm font-bold text-[#141413] shadow-lg transition hover:bg-[#E6CC8F]"
                >
                  <ScanFace className="h-4 w-4" />
                  Find My Photos
                </Link>

                {user?.role === 'guest' ? (
                  <Link
                    to="/dashboard"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20"
                  >
                    <LayoutDashboard className="h-4 w-4 text-[#E6CC8F]" />
                    My Dashboard
                  </Link>
                ) : user?.role === 'admin' ||
                  (user?.role === 'photographer' && user?.approvalStatus === 'approved') ? (
                  <Link
                    to="/studio"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20"
                  >
                    Open Studio
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : user?.role === 'photographer' ? (
                  <Link
                    to="/photographer/status"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20"
                  >
                    Application Status
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <Link
                    to="/auth?mode=register"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20"
                  >
                    Get Started
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )}

                <a
                  href="#curated-gallery"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-black/40 px-5 py-3.5 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/15"
                >
                  <Images className="h-4 w-4 text-[#C9A24D]" />
                  Studio Gallery
                </a>

                {events.length > 0 && (
                  <Link
                    to={firstLiveGalleryPath}
                    className="inline-flex items-center gap-2 rounded-2xl border border-[#C9A24D]/45 bg-black/45 px-5 py-3.5 text-sm font-semibold text-[#E6CC8F] backdrop-blur-md transition hover:bg-[#C9A24D]/20"
                  >
                    <Eye className="h-4 w-4" />
                    Live Gallery
                  </Link>
                )}
              </div>

              <div className="mt-10 grid grid-cols-3 gap-4 border-t border-white/15 pt-6 sm:max-w-lg">
                <div>
                  <p className="font-display text-2xl font-bold text-[#E6CC8F]">&lt; 3s</p>
                  <p className="text-xs text-white/70">Shutter to Gallery</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-bold text-[#E6CC8F]">128-D</p>
                  <p className="text-xs text-white/70">Neural Face Vectors</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-bold text-[#E6CC8F]">100%</p>
                  <p className="text-xs text-white/70">Private Guest Matching</p>
                </div>
              </div>
            </div>

            {/* Live Workflow Preview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-white/20 bg-black/55 p-6 shadow-2xl backdrop-blur-xl">
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                      Live Tether Pipeline
                    </span>
                  </div>
                  <span className="font-mono text-xs text-white/70">Canon EOS R5 • USB-C</span>
                </div>

                <div className="mt-5 space-y-3.5">
                  {[
                    {
                      icon: Usb,
                      title: '1. DSLR → Laptop Agent',
                      desc: 'Detects new captures from Canon, Nikon, Sony, or digiCamControl automatically.',
                    },
                    {
                      icon: QrCode,
                      title: '2. Branded QR Event Access',
                      desc: 'Guests scan the venue QR standee to open their authorized gallery.',
                    },
                    {
                      icon: ShieldCheck,
                      title: '3. Consent-Based AI Selfie Match',
                      desc: 'Guests upload one selfie to unlock only their own photos privately.',
                    },
                    {
                      icon: MessageCircle,
                      title: '4. Instant WhatsApp & ZIP Delivery',
                      desc: 'Share high-res frames on WhatsApp or download multi-photo ZIPs.',
                    },
                  ].map((step) => (
                    <div
                      key={step.title}
                      className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/5 p-3.5 transition hover:border-[#C9A24D]/40"
                    >
                      <div className="rounded-xl bg-[#C9A24D]/20 p-2 text-[#E6CC8F]">
                        <step.icon className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">{step.title}</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-white/70">{step.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Animated Promotional Slider */}
      <PromoSlider />

      {/* 3. Promotional Advertisement Banners: Wedding, Birthday, Reception & Event Photography */}
      <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Signature Packages &amp; Experiences
            </p>
            <h2 className="mt-1 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
              Photography Built for Every Occasion
            </h2>
          </div>
          <Link
            to="/auth?mode=register"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#141413] hover:text-[#C9A24D]"
          >
            Launch Your Event Package <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PROMO_CATEGORIES.map((ad) => (
            <div
              key={ad.id}
              className="group relative flex h-[380px] flex-col justify-between overflow-hidden rounded-3xl border border-[#141413]/10 bg-[#141413] p-6 text-white shadow-lg transition duration-300 hover:-translate-y-1.5 hover:shadow-2xl"
            >
              <img
                src={ad.image}
                alt={ad.tag}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-110"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0D0C0B] via-[#141413]/55 to-black/30 transition group-hover:via-[#141413]/65" />

              <div className="relative flex items-center justify-between gap-2">
                <span className="rounded-full border border-[#C9A24D]/50 bg-black/55 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[#E6CC8F] backdrop-blur-md">
                  {ad.tag}
                </span>
              </div>

              <div className="relative">
                <p className="font-mono text-[11px] font-medium text-[#E6CC8F]">{ad.highlight}</p>
                <h3 className="mt-1 font-display text-2xl font-bold leading-snug text-white">
                  {ad.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-white/80">{ad.tagline}</p>

                <div className="mt-4">
                  {ad.isRouterLink ? (
                    <Link
                      to={ad.href}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-4 py-2 text-xs font-bold text-[#141413] transition hover:bg-[#E6CC8F]"
                    >
                      {ad.ctaLabel}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <a
                      href={ad.href}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-[#C9A24D] hover:text-[#141413]"
                    >
                      {ad.ctaLabel}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Curated Photography Gallery & Interactive Category Showcase */}
      <section id="curated-gallery" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Curated Studio Showcase
            </p>
            <h2 className="mt-1 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
              Cinematic Photography Gallery
            </h2>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Photography categories">
            {GALLERY_FILTER_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveCategory(tab.id);
                    setLightboxIdx(-1);
                  }}
                  className={`rounded-full px-4 py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-[#141413] text-[#E6CC8F] shadow-md'
                      : 'border border-[#141413]/15 bg-white text-[#141413] hover:border-[#C9A24D]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredCuratedPhotos.map((shot, idx) => (
            <button
              key={shot.id}
              type="button"
              onClick={() => {
                setLightboxIdx(idx);
                setLightboxZoom(false);
              }}
              className="group relative h-72 overflow-hidden rounded-3xl border border-[#141413]/10 bg-[#141413] text-left shadow-md transition duration-300 hover:-translate-y-1.5 hover:shadow-2xl"
            >
              <img
                src={shot.image}
                alt={shot.title}
                loading="lazy"
                className="h-full w-full object-cover transition duration-700 group-hover:scale-110"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent transition group-hover:via-black/30" />
              <div className="absolute left-4 top-4 flex items-center gap-2">
                <span className="rounded-full border border-[#C9A24D]/50 bg-black/65 px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-[#E6CC8F] backdrop-blur-sm">
                  {shot.categoryLabel}
                </span>
              </div>
              <span className="absolute right-4 top-4 rounded-full bg-black/65 p-2 text-white/90 opacity-90 backdrop-blur-sm transition group-hover:bg-[#C9A24D] group-hover:text-[#141413]">
                <Eye className="h-4 w-4" />
              </span>
              <div className="absolute inset-x-5 bottom-5">
                <p className="font-mono text-[11px] text-[#E6CC8F]">{shot.camera}</p>
                <h3 className="mt-1 font-display text-xl font-bold text-white">{shot.title}</h3>
                <p className="mt-1 flex items-center gap-1 text-xs text-white/75">
                  <MapPin className="h-3 w-3 text-[#C9A24D]" />
                  {shot.location}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 5. Featured Events Section with Rich Photo Cards */}
      <section id="live-events" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Featured Celebrations
            </p>
            <h2 className="mt-1 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
              Live Event Galleries
              {activeCategory !== 'all' && (
                <span className="ml-2 text-lg font-medium text-[#C9A24D]">
                  • {GALLERY_FILTER_TABS.find((t) => t.id === activeCategory)?.label}
                </span>
              )}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {activeCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className="rounded-full border border-[#141413]/15 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#141413] hover:border-[#C9A24D]"
              >
                Show All Categories
              </button>
            )}
            <Link
              to="/admin/login"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#141413] hover:text-[#C9A24D]"
            >
              Admin? Sign in <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-3xl bg-stone" />
            ))}
          </div>
        ) : filteredLiveEvents.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-[#141413]/10 bg-white p-12 text-center">
            <Camera className="mx-auto h-10 w-10 text-[#C9A24D]" />
            <p className="mt-3 font-display text-xl font-semibold">
              {events.length === 0
                ? 'No public galleries live yet'
                : 'No live galleries in this category yet'}
            </p>
            <p className="mt-1 text-sm text-[#6D6A64]">
              {events.length === 0
                ? 'Register as an Event Guest to explore upcoming galleries, or sign in as Admin to publish an event.'
                : 'Switch categories above or view all live events.'}
            </p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredLiveEvents.map((ev) => {
              const fallbackImg =
                CATEGORY_FALLBACK_IMAGES[ev.category] || '/images/promo-wedding.webp';
              const coverSrc = ev.coverUrl ? resolveMediaUrl(ev.coverUrl) : fallbackImg;

              return (
                <Link
                  key={ev._id}
                  to={
                    ev.accessMode === 'pin_protected'
                      ? `/e/${ev.slug}`
                      : `/e/${ev.slug}?k=${ev.qrToken}`
                  }
                  className="group overflow-hidden rounded-3xl border border-[#141413]/10 bg-white shadow-sm transition duration-300 hover:-translate-y-1.5 hover:shadow-2xl"
                >
                  <div className="relative h-60 overflow-hidden bg-[#1E1C1A]">
                    <img
                      src={coverSrc}
                      alt={ev.title}
                      loading="lazy"
                      onError={(e) => {
                        if (e.currentTarget.dataset.fallbackApplied) return;
                        e.currentTarget.dataset.fallbackApplied = '1';
                        e.currentTarget.src = fallbackImg;
                      }}
                      className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                    <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#E6CC8F] backdrop-blur-sm">
                      {ev.accessMode === 'pin_protected' && <Lock className="h-3 w-3" />}
                      {ev.category}
                    </span>
                    <span className="absolute right-4 top-4 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                      Live
                    </span>
                    <div className="absolute inset-x-4 bottom-4 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#141413] shadow-sm">
                        <Images className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {ev.photoCount} photos
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A24D] px-3 py-1 text-xs font-bold text-[#141413] opacity-95 transition group-hover:bg-[#E6CC8F]">
                        View Gallery
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className="font-display text-xl font-bold text-[#141413] group-hover:text-[#A37F33]">
                      {ev.title}
                    </h3>
                    <div className="mt-2.5 flex flex-col gap-1 text-xs text-[#6D6A64]">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {new Date(ev.date).toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-[#C9A24D]" />
                        {ev.location}
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Photographer Portfolio & Promotional Section */}
      <section className="relative overflow-hidden bg-[#141413] py-20 text-[#FAF8F5]">
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'radial-gradient(circle at 15% 20%, rgba(201,162,77,0.3), transparent 45%), radial-gradient(circle at 85% 80%, rgba(201,162,77,0.2), transparent 50%)',
          }}
        />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            {/* Editorial Studio Portrait */}
            <div className="lg:col-span-5">
              <div className="relative overflow-hidden rounded-3xl border border-[#C9A24D]/30 bg-[#1E1C1A] shadow-2xl">
                <img
                  src="/images/portfolio-photographer.webp"
                  alt="Professional event photographer with DSLR camera"
                  loading="lazy"
                  className="h-[460px] w-full object-cover object-top sm:h-[520px]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0D0C0B] via-transparent to-transparent" />
                <div className="absolute inset-x-5 bottom-5 rounded-2xl border border-white/15 bg-black/65 p-4 backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-display text-lg font-bold text-white">
                        Built for Pro Studios &amp; Solo Shooters
                      </p>
                      <p className="font-mono text-[11px] text-[#E6CC8F]">
                        Canon • Nikon • Sony • Fujifilm Tether Ready
                      </p>
                    </div>
                    <Award className="h-7 w-7 shrink-0 text-[#C9A24D]" />
                  </div>
                </div>
              </div>
            </div>

            {/* Promotional Narrative & Curated Portfolio Strip */}
            <div className="lg:col-span-7">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
                For Photographers &amp; Creative Agencies
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">
                Turn Every Event Into Your{' '}
                <span className="italic text-[#E6CC8F]">Fastest Brand Referral Engine.</span>
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-white/75 sm:text-base">
                Stop spending weeks sorting hard drives while event excitement fades. AuraShot pairs
                your DSLR camera directly to branded client galleries with automatic EXIF tagging,
                SHA-256 deduplication, printable QR table cards, and private AI selfie discovery.
              </p>

              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  'Direct DSLR USB & tether folder agent',
                  'Custom branded QR standee & print posters',
                  'Private 128-D AI face matching per guest',
                  'Studio analytics, albums & bulk ZIP exports',
                ].map((point) => (
                  <div key={point} className="flex items-center gap-2.5 text-sm text-white/90">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#C9A24D]" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>

              {/* 3-Card Portfolio Sample Strip */}
              <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
                {PORTFOLIO_SHOWCASE.map((shot) => (
                  <div
                    key={shot.title}
                    className="group relative h-40 overflow-hidden rounded-2xl border border-white/15 bg-black"
                  >
                    <img
                      src={shot.image}
                      alt={shot.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-110"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                    <div className="absolute inset-x-3 bottom-3">
                      <p className="text-xs font-bold text-white">{shot.title}</p>
                      <p className="font-mono text-[10px] text-[#E6CC8F]">{shot.camera}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  to={
                    user?.role === 'admin' ||
                    (user?.role === 'photographer' &&
                      !user?.mustChangePassword &&
                      user?.approvalStatus === 'approved')
                      ? '/studio'
                      : user?.role === 'photographer' && user?.mustChangePassword
                      ? '/photographer/change-password'
                      : '/photographer/login'
                  }
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-6 py-3.5 text-sm font-bold text-[#141413] shadow-lg transition hover:bg-[#E6CC8F]"
                >
                  Photographer Sign In
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href="#live-events"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-white/15"
                >
                  <Heart className="h-4 w-4 text-[#C9A24D]" />
                  Explore Events
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. AuraShot Studio Footer */}
      <footer className="border-t border-[#C9A24D]/25 bg-[#0E0D0C] text-[#FAF8F5]">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="md:col-span-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#141413] text-[#E6CC8F] ring-1 ring-[#C9A24D]/45">
                  <Camera className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-xl font-bold tracking-[0.14em] text-[#E6CC8F]">
                    AURASHOT
                  </p>
                  <p className="text-[11px] uppercase tracking-widest text-white/60">
                    Cinematic Event Photography Studio
                  </p>
                </div>
              </div>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/75">
                Capture Every Moment. Keep It Forever. Instant DSLR gallery streaming, QR event
                sharing, and consent-based AI photo discovery for every celebration.
              </p>
            </div>

            <div className="md:col-span-3">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
                Galleries &amp; Features
              </p>
              <ul className="mt-3 space-y-2 text-sm text-white/75">
                <li>
                  <a href="#curated-gallery" className="hover:text-[#E6CC8F]">
                    Photography Showcase
                  </a>
                </li>
                <li>
                  <a href="#live-events" className="hover:text-[#E6CC8F]">
                    Live Event Galleries
                  </a>
                </li>
                <li>
                  <Link to="/face-scanner" className="hover:text-[#E6CC8F]">
                    AI Selfie Photo Match
                  </Link>
                </li>
                <li>
                  <Link to="/mobile-camera" className="hover:text-[#E6CC8F]">
                    Mobile Camera Upload
                  </Link>
                </li>
              </ul>
            </div>

            <div className="md:col-span-4">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
                User &amp; Studio Portals
              </p>
              <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-white/75">
                <li>
                  <Link to={user?.role === 'guest' ? '/dashboard' : '/auth'} className="hover:text-[#E6CC8F]">
                    {user?.role === 'guest' ? 'My Guest Dashboard' : 'Guest Sign In'}
                  </Link>
                </li>
                <li>
                  <Link to="/auth?mode=register" className="hover:text-[#E6CC8F]">
                    Guest Registration
                  </Link>
                </li>
                <li>
                  <Link to="/forgot-password" className="hover:text-[#E6CC8F]">
                    Forgot Password
                  </Link>
                </li>
                <li>
                  <Link to="/photographer/login" className="hover:text-[#E6CC8F]">
                    Photographer Portal
                  </Link>
                </li>
                <li>
                  <Link to="/admin/login" className="hover:text-[#E6CC8F]">
                    Admin Console
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-white/10 pt-6 text-xs text-white/55 sm:flex-row">
            <p>© {new Date().getFullYear()} AuraShot Photography Studio. All rights reserved.</p>
            <p className="font-mono text-[#E6CC8F]/80">Capture Every Moment. Keep It Forever.</p>
          </div>
        </div>
      </footer>

      {/* Homepage Showcase Photo Lightbox Modal */}
      {activeLightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={activeLightboxPhoto.title}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 sm:px-6">
            <div>
              <p className="text-sm font-bold text-white">{activeLightboxPhoto.title}</p>
              <p className="font-mono text-[11px] text-[#E6CC8F]">
                {activeLightboxPhoto.categoryLabel} • {activeLightboxPhoto.camera}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => !z)}
                className="rounded-xl bg-white/10 p-2 text-white/85 transition hover:bg-white/20"
                aria-label={lightboxZoom ? 'Zoom out' : 'Zoom in'}
              >
                {lightboxZoom ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setLightboxIdx(-1)}
                className="rounded-xl bg-white/10 p-2 text-white/85 transition hover:bg-white/20"
                aria-label="Close gallery preview"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="relative flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
            {lightboxIdx > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx((i) => Math.max(0, i - 1));
                  setLightboxZoom(false);
                }}
                className="absolute left-3 z-10 rounded-full bg-black/65 p-3 text-white hover:bg-black/90 sm:left-6"
                aria-label="Previous showcase photo"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            <img
              src={activeLightboxPhoto.image}
              alt={activeLightboxPhoto.title}
              onClick={() => setLightboxZoom((z) => !z)}
              className={`max-h-[82vh] rounded-xl object-contain transition-transform duration-300 ${
                lightboxZoom ? 'scale-150 cursor-zoom-out' : 'max-w-full cursor-zoom-in'
              }`}
            />

            {lightboxIdx < filteredCuratedPhotos.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  setLightboxIdx((i) => Math.min(filteredCuratedPhotos.length - 1, i + 1));
                  setLightboxZoom(false);
                }}
                className="absolute right-3 z-10 rounded-full bg-black/65 p-3 text-white hover:bg-black/90 sm:right-6"
                aria-label="Next showcase photo"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

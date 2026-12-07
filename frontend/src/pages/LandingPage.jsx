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
  college: '/images/promo-event.webp',
  corporate: '/images/promo-event.webp',
  family: '/images/promo-wedding.webp',
};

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

  const firstLiveGalleryPath =
    events.length > 0
      ? events[0].accessMode === 'pin_protected'
        ? `/e/${events[0].slug}`
        : `/e/${events[0].slug}?k=${events[0].qrToken}`
      : '#live-events';

  return (
    <div className="min-h-screen bg-[#FAF8F5]">
      {/* 1. Full-Width Wedding Photography Hero Banner */}
      <section className="relative min-h-[640px] overflow-hidden bg-[#121110] text-[#FAF8F5] lg:min-h-[700px]">
        <img
          src="/images/hero-wedding.webp"
          alt="Royal wedding golden hour photography"
          className="animate-ken-burns absolute inset-0 h-full w-full object-cover object-center"
        />
        {/* Luxury editorial dark + champagne gradient overlays */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#0E0D0C]/92 via-[#141413]/75 to-[#141413]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#121110] via-transparent to-black/35" />

        <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#C9A24D]/50 bg-black/45 px-4 py-1.5 text-xs font-semibold uppercase tracking-widest text-[#E6CC8F] backdrop-blur-md">
                <Sparkles className="h-3.5 w-3.5" />
                Live DSLR Delivery • AI Face Discovery
              </div>

              <h1 className="mt-5 font-display text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl lg:text-6xl">
                Every Wedding &amp; Event Memory,{' '}
                <span className="italic text-[#E6CC8F]">Delivered Before the Night Ends.</span>
              </h1>

              <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#FAF8F5]/85 sm:text-lg">
                Connect your DSLR camera to your laptop, stream photographs automatically to branded
                QR event galleries, and let every guest discover their personal portraits via
                consent-first AI selfie matching and one-tap WhatsApp sharing.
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

                {user?.role === 'photographer' || user?.role === 'admin' ? (
                  <Link
                    to="/studio"
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/20"
                  >
                    Open Studio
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
                  href="#live-events"
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-black/40 px-5 py-3.5 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/15"
                >
                  Explore Events
                </a>

                {events.length > 0 && (
                  <Link
                    to={firstLiveGalleryPath}
                    className="inline-flex items-center gap-2 rounded-2xl border border-[#C9A24D]/45 bg-black/45 px-5 py-3.5 text-sm font-semibold text-[#E6CC8F] backdrop-blur-md transition hover:bg-[#C9A24D]/20"
                  >
                    <Eye className="h-4 w-4" />
                    View Gallery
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

      {/* 4. Featured Events Section with Rich Photo Cards */}
      <section id="live-events" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
              Featured Celebrations
            </p>
            <h2 className="mt-1 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
              Live Event Galleries
            </h2>
          </div>
          <Link
            to="/auth"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#141413] hover:text-[#C9A24D]"
          >
            Photographer or Admin? Sign in <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {loading ? (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 animate-pulse rounded-3xl bg-stone" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-[#141413]/10 bg-white p-12 text-center">
            <Camera className="mx-auto h-10 w-10 text-[#C9A24D]" />
            <p className="mt-3 font-display text-xl font-semibold">No public galleries live yet</p>
            <p className="mt-1 text-sm text-[#6D6A64]">
              Sign in as a Photographer to create your first event gallery.
            </p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((ev) => {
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
                  to={user?.role === 'photographer' || user?.role === 'admin' ? '/studio' : '/auth?mode=register'}
                  className="inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-6 py-3.5 text-sm font-bold text-[#141413] shadow-lg transition hover:bg-[#E6CC8F]"
                >
                  Get Started as Photographer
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
    </div>
  );
}

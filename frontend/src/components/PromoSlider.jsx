import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Camera,
  QrCode,
  PartyPopper,
  Crown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const SLIDES = [
  {
    id: 'wedding-promo',
    badge: 'Wedding Photography • Live DSLR Delivery',
    title: 'Royal Wedding Moments Delivered Before the Vidaai',
    subtitle:
      'Capture pheras, varmala, and candid laughter directly from your tethered DSLR into a private QR-protected wedding gallery with instant AI selfie matching.',
    offer: '4K Originals + Printable QR Standee',
    image: '/images/promo-wedding.webp',
    icon: Crown,
    primaryCta: { label: 'Explore Events', href: '#live-events', isAnchor: true },
    secondaryCta: { label: 'Get Started', href: '/auth?mode=register', isAnchor: false },
  },
  {
    id: 'reception-promo',
    badge: 'Grand Receptions • Instant Guest Portraits',
    title: 'Every Reception Spotlight & First Dance, Shared in Seconds',
    subtitle:
      'Guests scan their table QR card, snap a quick selfie with consent, and unlock their private collection ready for one-tap WhatsApp sharing.',
    offer: 'Sub-3s Shutter-to-Phone Sync',
    image: '/images/promo-reception.webp',
    icon: Sparkles,
    primaryCta: { label: 'View Gallery', href: '#live-events', isAnchor: true },
    secondaryCta: { label: 'Studio Portal', href: '/studio', isAnchor: false, authOnly: true },
  },
  {
    id: 'birthday-promo',
    badge: 'Birthday & Milestone Soirées',
    title: 'Candlelit Toasts, Sparklers & Unforgettable Party Reels',
    subtitle:
      'Turn milestone birthdays and private soirées into shareable luxury digital albums with multi-photo ZIP downloads and zero compressed screenshots.',
    offer: 'Zero-Compression Cloud Vault',
    image: '/images/promo-birthday.webp',
    icon: PartyPopper,
    primaryCta: { label: 'Explore Events', href: '#live-events', isAnchor: true },
    secondaryCta: { label: 'Get Started', href: '/auth?mode=register', isAnchor: false },
  },
  {
    id: 'event-promo',
    badge: 'College Galas & Cultural Festivals',
    title: 'Multi-Photographer Coverage for Large Campus & Stage Events',
    subtitle:
      'Pair multiple DSLR stations simultaneously, auto-tag stage albums, and let hundreds of attendees discover their stage portraits effortlessly.',
    offer: 'Multi-Camera USB & Tether Support',
    image: '/images/promo-event.webp',
    icon: QrCode,
    primaryCta: { label: 'View Gallery', href: '#live-events', isAnchor: true },
    secondaryCta: { label: 'Get Started', href: '/auth?mode=register', isAnchor: false },
  },
];

export default function PromoSlider() {
  const { user } = useAuth();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  const next = useCallback(() => {
    setActive((prev) => (prev + 1) % SLIDES.length);
  }, []);

  const prev = useCallback(() => {
    setActive((prev) => (prev - 1 + SLIDES.length) % SLIDES.length);
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(next, 5500);
    return () => clearInterval(timer);
  }, [paused, next]);

  return (
    <section
      className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C9A24D]">
            Commercial Showcase
          </p>
          <h2 className="mt-1 font-display text-3xl font-bold text-[#141413] sm:text-4xl">
            Crafted for Every Celebration
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prev}
            aria-label="Previous slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#141413]/15 bg-white text-[#141413] shadow-sm transition hover:bg-[#141413] hover:text-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label="Next slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#141413]/15 bg-white text-[#141413] shadow-sm transition hover:bg-[#141413] hover:text-white"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Animated Slider Container */}
      <div className="relative h-[460px] overflow-hidden rounded-3xl border border-[#141413]/10 bg-[#141413] shadow-2xl sm:h-[500px] lg:h-[540px]">
        {SLIDES.map((slide, idx) => {
          const isActive = idx === active;
          const Icon = slide.icon;
          const secondaryHref =
            slide.secondaryCta.authOnly && !user ? '/auth?mode=register' : slide.secondaryCta.href;
          const secondaryLabel =
            slide.secondaryCta.authOnly && !user ? 'Get Started' : slide.secondaryCta.label;

          return (
            <div
              key={slide.id}
              aria-hidden={!isActive}
              className={`absolute inset-0 transition-all duration-700 ease-out ${
                isActive
                  ? 'z-10 scale-100 opacity-100'
                  : 'pointer-events-none z-0 scale-105 opacity-0'
              }`}
            >
              <img
                src={slide.image}
                alt={slide.title}
                loading={idx === 0 ? 'eager' : 'lazy'}
                className={`h-full w-full object-cover ${isActive ? 'animate-ken-burns' : ''}`}
              />
              {/* Editorial dark & gold vignette overlay */}
              <div className="absolute inset-0 bg-gradient-to-r from-[#0D0C0B]/92 via-[#141413]/70 to-[#141413]/25" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0D0C0B]/85 via-transparent to-black/25" />

              <div className="relative flex h-full flex-col justify-end p-6 sm:p-10 lg:max-w-3xl lg:justify-center lg:p-14">
                <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#C9A24D]/45 bg-black/50 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-[#E6CC8F] backdrop-blur-md">
                  <Icon className="h-3.5 w-3.5" />
                  {slide.badge}
                </div>

                <h3 className="mt-4 font-display text-2xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">
                  {slide.title}
                </h3>

                <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">
                  {slide.subtitle}
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <a
                    href={slide.primaryCta.href}
                    className="inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-5 py-3 text-xs font-bold uppercase tracking-wider text-[#141413] shadow-lg transition hover:bg-[#E6CC8F] sm:text-sm"
                  >
                    {slide.primaryCta.label}
                    <ArrowRight className="h-4 w-4" />
                  </a>

                  <Link
                    to={secondaryHref}
                    className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-5 py-3 text-xs font-semibold text-white backdrop-blur-md transition hover:bg-white/20 sm:text-sm"
                  >
                    <Camera className="h-4 w-4 text-[#E6CC8F]" />
                    {secondaryLabel}
                  </Link>

                  <span className="hidden rounded-xl border border-white/15 bg-black/45 px-3.5 py-2 font-mono text-[11px] text-[#E6CC8F] backdrop-blur-sm md:inline-block">
                    {slide.offer}
                  </span>
                </div>
              </div>
            </div>
          );
        })}

        {/* Slide Indicators */}
        <div className="absolute bottom-5 right-6 z-20 flex items-center gap-2 sm:bottom-7 sm:right-10">
          {SLIDES.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActive(idx)}
              aria-label={`Go to slide ${idx + 1}`}
              className={`h-2 overflow-hidden rounded-full transition-all ${
                idx === active ? 'w-10 bg-white/30' : 'w-2.5 bg-white/40 hover:bg-white/70'
              }`}
            >
              {idx === active && (
                <span
                  key={`${active}-${paused}`}
                  className={`block h-full bg-[#C9A24D] ${paused ? 'w-full' : 'animate-slide-progress'}`}
                />
              )}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

import { useEffect, useState, useRef } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  Camera,
  ZoomIn,
  ZoomOut,
  Check,
  MessageCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, resolveMediaUrl } from '../api/client';
import { downloadRemoteMedia } from '../utils/mediaHelpers';

export default function PhotoLightbox({
  photos,
  activeIndex,
  onClose,
  onNavigate,
  eventId,
  allowDownload = true,
}) {
  const [zoomed, setZoomed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const touchStartXRef = useRef(null);

  const photo = photos?.[activeIndex];

  useEffect(() => {
    setZoomed(false);
    setCopied(false);
  }, [activeIndex]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && activeIndex > 0) onNavigate(activeIndex - 1);
      if (e.key === 'ArrowRight' && activeIndex < photos.length - 1) onNavigate(activeIndex + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, photos.length, onClose, onNavigate]);

  if (!photo) return null;

  const handleShare = async (openWhatsApp = false) => {
    try {
      setSharing(true);
      const res = await api.post(`/events/${eventId}/photos/${photo._id}/share-link`);
      if (openWhatsApp) {
        window.open(res.data.whatsappUrl, '_blank', 'noopener,noreferrer');
      } else {
        await navigator.clipboard.writeText(res.data.shareUrl);
        setCopied(true);
        toast.success('Authorized share link copied!');
        setTimeout(() => setCopied(false), 2500);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not generate share link');
    } finally {
      setSharing(false);
    }
  };

  const exifParts = [
    photo.exif?.cameraModel,
    photo.exif?.focalLength,
    photo.exif?.aperture,
    photo.exif?.shutterSpeed,
    photo.exif?.iso ? `ISO ${photo.exif.iso}` : '',
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0C0C0B]/95 text-white backdrop-blur-md">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{photo.originalName}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-white/60">
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-[#E6CC8F]">
              {photo.album}
            </span>
            {photo.source === 'dslr_agent' && (
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
                DSLR Live
              </span>
            )}
            {photo.source === 'mobile_camera' && (
              <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[11px] text-sky-300">
                Mobile Live
              </span>
            )}
            {exifParts.length > 0 && (
              <span className="hidden items-center gap-1 font-mono text-[11px] sm:inline-flex">
                <Camera className="h-3 w-3" />
                {exifParts.join(' · ')}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => setZoomed((z) => !z)}
            className="rounded-xl bg-white/10 p-2 text-white/80 transition hover:bg-white/20 hover:text-white"
            title={zoomed ? 'Zoom out' : 'Zoom in'}
          >
            {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </button>

          <button
            onClick={() => handleShare(false)}
            disabled={sharing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-semibold transition hover:bg-white/20"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy Link'}</span>
          </button>

          <button
            onClick={() => handleShare(true)}
            disabled={sharing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-semibold text-black transition hover:bg-[#20BD5A]"
          >
            <MessageCircle className="h-4 w-4" />
            <span className="hidden sm:inline">WhatsApp</span>
          </button>

          {allowDownload && (
            <button
              type="button"
              onClick={() =>
                downloadRemoteMedia(
                  resolveMediaUrl(photo.downloadUrl),
                  photo.originalName || 'aurashot-photo.jpg'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-3.5 py-2 text-xs font-semibold text-[#141413] transition hover:bg-[#E6CC8F]"
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">Download</span>
            </button>
          )}

          <button
            onClick={onClose}
            className="ml-1 rounded-xl bg-white/10 p-2 text-white/80 transition hover:bg-white/20 hover:text-white"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Image Viewport */}
      <div
        className="relative flex flex-1 items-center justify-center overflow-auto p-3 sm:p-8"
        onTouchStart={(e) => {
          if (!zoomed && e.touches?.length === 1) {
            touchStartXRef.current = e.touches[0].clientX;
          }
        }}
        onTouchEnd={(e) => {
          if (zoomed || touchStartXRef.current === null || !e.changedTouches?.length) return;
          const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
          touchStartXRef.current = null;
          if (deltaX > 50 && activeIndex > 0) onNavigate(activeIndex - 1);
          else if (deltaX < -50 && activeIndex < photos.length - 1) onNavigate(activeIndex + 1);
        }}
      >
        {activeIndex > 0 && (
          <button
            onClick={() => onNavigate(activeIndex - 1)}
            className="absolute left-3 z-10 rounded-full bg-black/60 p-3 text-white/90 transition hover:bg-black/90 sm:left-6"
            aria-label="Previous photo"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        <img
          src={resolveMediaUrl(photo.previewUrl)}
          alt={photo.originalName}
          onClick={() => setZoomed((z) => !z)}
          className={`max-h-full rounded-lg object-contain transition-transform duration-300 ${
            zoomed ? 'scale-150 cursor-zoom-out' : 'max-w-full cursor-zoom-in'
          }`}
        />

        {activeIndex < photos.length - 1 && (
          <button
            onClick={() => onNavigate(activeIndex + 1)}
            className="absolute right-3 z-10 rounded-full bg-black/60 p-3 text-white/90 transition hover:bg-black/90 sm:right-6"
            aria-label="Next photo"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      {/* Footer Counter */}
      <div className="border-t border-white/10 px-6 py-2.5 text-center text-xs text-white/50">
        {activeIndex + 1} of {photos.length} • Use ← → arrow keys to browse
      </div>
    </div>
  );
}

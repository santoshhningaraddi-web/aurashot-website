import { useState, useEffect, useCallback } from 'react';
import { X, Download, Printer, Copy, Check, MessageCircle, Lock, Wifi } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../api/client';

export default function QrPosterModal({ eventId, onClose }) {
  const [qrData, setQrData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [customOrigin, setCustomOrigin] = useState('');

  const fetchQr = useCallback(
    async (baseUrlOverride = '') => {
      try {
        setLoading(true);
        const res = await api.get(`/events/${eventId}/qr`, {
          params: baseUrlOverride ? { baseUrl: baseUrlOverride } : {},
        });
        setQrData(res.data);
        if (res.data?.resolvedOrigin) {
          setCustomOrigin(res.data.resolvedOrigin);
        }
      } catch (err) {
        toast.error(err.response?.data?.error || 'Failed to generate QR code');
        onClose();
      } finally {
        setLoading(false);
      }
    },
    [eventId, onClose]
  );

  useEffect(() => {
    fetchQr();
  }, [fetchQr]);

  const handleCopy = async () => {
    if (!qrData) return;
    await navigator.clipboard.writeText(qrData.shareUrl);
    setCopied(true);
    toast.success('Event QR link copied!');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadSvg = () => {
    if (!qrData?.qrSvg) return;
    const blob = new Blob([qrData.qrSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${qrData.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOriginApply = (e) => {
    e.preventDefault();
    if (!customOrigin.trim()) return;
    fetchQr(customOrigin.trim());
  };

  const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : '';
  const proto = typeof window !== 'undefined' ? window.location.protocol : 'http:';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-[#FAF8F5] p-6 shadow-2xl sm:p-8">
        <button
          onClick={onClose}
          className="no-print absolute right-5 top-5 rounded-xl p-2 text-[#141413]/60 hover:bg-[#141413]/10 hover:text-[#141413]"
        >
          <X className="h-5 w-5" />
        </button>

        {loading && !qrData ? (
          <div className="flex h-72 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
          </div>
        ) : qrData ? (
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#C9A24D]">
              Scan To View Live Event Photos
            </p>
            <h3 className="mt-1 font-display text-2xl font-bold text-[#141413]">{qrData.title}</h3>
            <p className="mt-1 text-xs text-[#6D6A64]">
              {new Date(qrData.date).toLocaleDateString()} • {qrData.location}
            </p>

            <div className="mx-auto mt-5 inline-block rounded-2xl border border-[#141413]/10 bg-white p-4 shadow-sm">
              <img
                src={qrData.qrDataUrl}
                alt={`QR Code for ${qrData.title}`}
                className="h-56 w-56 object-contain"
              />
            </div>

            {qrData.accessMode === 'pin_protected' && qrData.accessPin && (
              <div className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#141413] px-4 py-1.5 text-xs font-semibold text-[#E6CC8F]">
                <Lock className="h-3.5 w-3.5" />
                Event PIN: <span className="font-mono text-sm tracking-widest">{qrData.accessPin}</span>
              </div>
            )}

            <div className="no-print mt-4 rounded-xl border border-[#141413]/10 bg-white px-3 py-2 text-left">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#6D6A64]">
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Wifi className="h-3.5 w-3.5" />
                  Same Wi-Fi Gallery URL
                </span>
                <span>{loading ? 'Updating QR...' : 'Ready to scan'}</span>
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-[#141413]">
                {qrData.shareUrl}
              </p>

              {Array.isArray(qrData.lanIps) && qrData.lanIps.length > 0 && (
                <form onSubmit={handleOriginApply} className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <select
                    value={customOrigin}
                    onChange={(e) => {
                      setCustomOrigin(e.target.value);
                      fetchQr(e.target.value);
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-[#141413]/15 bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[#C9A24D]"
                    title="Select Laptop Wi-Fi Network Address"
                  >
                    {qrData.lanIps.map((item) => {
                      const candidate = `${proto}//${item.address}${port}`;
                      return (
                        <option key={`${item.name}-${item.address}`} value={candidate}>
                          {item.name}: {candidate}
                        </option>
                      );
                    })}
                    {!qrData.lanIps.some(
                      (item) => `${proto}//${item.address}${port}` === customOrigin
                    ) && (
                      <option value={customOrigin}>{customOrigin}</option>
                    )}
                  </select>
                </form>
              )}
            </div>

            <p className="mt-3 text-xs text-[#6D6A64]">
              Connect your phone to the same Wi-Fi network and scan this QR code to open the event gallery and match photos via AI selfie scan.
            </p>

            <div className="no-print mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <a
                href={qrData.qrDataUrl}
                download={`${qrData.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-qr.png`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2A2926]"
              >
                <Download className="h-4 w-4 text-[#C9A24D]" />
                Download PNG
              </a>
              <button
                onClick={handleDownloadSvg}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#141413] transition hover:bg-stone"
              >
                <Download className="h-4 w-4" />
                SVG
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#141413] transition hover:bg-stone"
              >
                <Printer className="h-4 w-4" />
                Print Poster
              </button>
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 bg-white px-4 py-2.5 text-xs font-semibold text-[#141413] transition hover:bg-stone"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy Link'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `You're invited to view & download photos from ${qrData.title}! 📸\n${qrData.shareUrl}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#20BD5A]"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

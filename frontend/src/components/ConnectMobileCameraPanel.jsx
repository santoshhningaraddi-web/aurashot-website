import { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  QrCode,
  Plus,
  Copy,
  Trash2,
  RefreshCw,
  Radio,
  CheckCircle2,
  AlertCircle,
  UploadCloud,
  WifiOff,
  ExternalLink,
  Check,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import toast from 'react-hot-toast';
import { api, createSocketConnection, formatBytes } from '../api/client';

const STATUS_BADGES = {
  connected: {
    label: 'Connected',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500 animate-pulse',
    Icon: CheckCircle2,
  },
  uploading: {
    label: 'Uploading',
    className: 'bg-amber-100 text-amber-900 border-amber-200',
    dotClass: 'bg-amber-500 animate-pulse',
    Icon: UploadCloud,
  },
  upload_success: {
    label: 'Upload successful',
    className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    Icon: CheckCircle2,
  },
  upload_failed: {
    label: 'Upload failed',
    className: 'bg-red-100 text-red-800 border-red-200',
    dotClass: 'bg-red-500',
    Icon: AlertCircle,
  },
  offline: {
    label: 'Disconnected',
    className: 'bg-stone text-[#6D6A64] border-[#141413]/10',
    dotClass: 'bg-stone-400',
    Icon: WifiOff,
  },
};

export default function ConnectMobileCameraPanel({ event, onPhotoDelivered }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [stationName, setStationName] = useState('');
  const [creating, setCreating] = useState(false);
  const [activePairing, setActivePairing] = useState(null);
  const [hostOrigin, setHostOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  );
  const [lanAddresses, setLanAddresses] = useState([]);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [liveTransfers, setLiveTransfers] = useState({});
  const [recentLogs, setRecentLogs] = useState([]);

  const loadDevices = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get(`/mobile-camera/devices?eventId=${event._id}`);
      setDevices(res.data.devices || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load mobile cameras');
    } finally {
      setLoading(false);
    }
  }, [event._id]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  // Automatically replace localhost with the laptop's accessible Wi-Fi LAN IP for phone QR scans
  useEffect(() => {
    let active = true;
    api
      .get('/network-info')
      .then((res) => {
        if (!active) return;
        const addrs = res.data?.lanAddresses || [];
        setLanAddresses(addrs);
        const isLocal =
          typeof window !== 'undefined' &&
          ['localhost', '127.0.0.1'].includes(window.location.hostname);
        if (isLocal && res.data?.defaultClientOrigin) {
          setHostOrigin(res.data.defaultClientOrigin);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const socket = createSocketConnection();
    socket.emit('join:event', { eventId: event._id });

    socket.on('mobile:status', (payload) => {
      if (payload.eventId !== event._id) return;
      setDevices((prev) =>
        prev.map((d) =>
          d._id === payload.deviceId
            ? {
                ...d,
                status: payload.status || d.status,
                cameraModel: payload.cameraModel || d.cameraModel,
                lastHeartbeatAt: payload.lastHeartbeatAt || d.lastHeartbeatAt,
                stats: {
                  ...d.stats,
                  ...(payload.lastError !== undefined ? { lastError: payload.lastError } : {}),
                },
              }
            : d
        )
      );
    });

    socket.on('mobile:upload:progress', (payload) => {
      if (payload.eventId !== event._id) return;
      setLiveTransfers((prev) => ({
        ...prev,
        [payload.deviceId]: {
          fileName: payload.fileName,
          progress: payload.progress,
        },
      }));
    });

    socket.on('mobile:upload:complete', (payload) => {
      if (payload.eventId !== event._id) return;
      setLiveTransfers((prev) => {
        const next = { ...prev };
        delete next[payload.deviceId];
        return next;
      });
      setRecentLogs((prev) => [
        {
          id: `${Date.now()}-${payload.fileName}`,
          type: 'success',
          message: `${payload.deviceName || 'Mobile'}: ${payload.fileName} uploaded`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      loadDevices();
      if (onPhotoDelivered && payload.photo) {
        onPhotoDelivered(payload.photo);
      }
    });

    socket.on('mobile:upload:error', (payload) => {
      if (payload.eventId !== event._id) return;
      setLiveTransfers((prev) => {
        const next = { ...prev };
        delete next[payload.deviceId];
        return next;
      });
      setRecentLogs((prev) => [
        {
          id: `${Date.now()}-err`,
          type: 'error',
          message: `${payload.deviceName || 'Mobile'}: ${payload.error}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      loadDevices();
    });

    return () => socket.disconnect();
  }, [event._id, loadDevices, onPhotoDelivered]);

  const handleGenerateQr = async (e) => {
    e.preventDefault();
    const label = stationName.trim() || `Mobile Camera #${devices.length + 1}`;
    try {
      setCreating(true);
      const res = await api.post('/mobile-camera/devices', {
        name: label,
        eventId: event._id,
        clientOrigin: hostOrigin,
      });
      if (
        res.data?.pairingUrl &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(hostOrigin.trim())
      ) {
        try {
          setHostOrigin(new URL(res.data.pairingUrl).origin);
        } catch {
          // ignore invalid URL parse
        }
      }
      setActivePairing(res.data);
      setStationName('');
      await loadDevices();
      toast.success(`Mobile Camera QR ready for "${label}"!`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to generate Mobile Camera QR');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (deviceId) => {
    try {
      await api.delete(`/mobile-camera/devices/${deviceId}`);
      setDevices((prev) => prev.filter((d) => d._id !== deviceId));
      if (activePairing?.device?._id === deviceId) setActivePairing(null);
      toast.success('Mobile camera pairing revoked');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to revoke mobile camera');
    }
  };

  const computedPairingUrl = activePairing
    ? /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(hostOrigin.trim()) && activePairing.pairingUrl
      ? activePairing.pairingUrl
      : `${hostOrigin.replace(/\/+$/, '')}/mobile-camera?token=${encodeURIComponent(
          activePairing.pairingToken
        )}`
    : '';

  const copyLink = async () => {
    if (!computedPairingUrl) return;
    await navigator.clipboard.writeText(computedPairingUrl);
    setCopiedUrl(true);
    toast.success('Mobile camera pairing link copied!');
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#C9A24D]/30 bg-gradient-to-br from-[#141413] to-[#23201B] p-6 text-white">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[#C9A24D]/20 px-3 py-1 text-xs font-semibold text-[#E6CC8F]">
              <Smartphone className="h-3.5 w-3.5" />
              Phone Rear Camera → Scan QR → Live Gallery
            </div>
            <h3 className="mt-2 font-display text-2xl font-semibold">
              Connect Mobile Camera (Multi-Phone Live Shoot)
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-white/75">
              Pair one or more iPhones or Android phones to{' '}
              <span className="text-[#E6CC8F]">{event.title}</span>. Scan the unique QR code on
              your phone to open the live rear-camera shooter — every confirmed capture streams
              directly into the live gallery alongside your DSLR cameras.
            </p>
          </div>
          <button
            type="button"
            onClick={loadDevices}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh Status
          </button>
        </div>
      </div>

      {/* Generate Unique Mobile Camera QR Form */}
      <form
        onSubmit={handleGenerateQr}
        className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm"
      >
        <h4 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
          Pair a Mobile Photographer Phone
        </h4>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-[#6D6A64]">
              Phone / Photographer Label
            </label>
            <input
              type="text"
              value={stationName}
              onChange={(e) => setStationName(e.target.value)}
              placeholder={`e.g., Arjun's iPhone 15 Pro (Station #${devices.length + 1})`}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-medium text-[#6D6A64]">
              QR Base URL (auto-detected LAN IP for Wi-Fi phones)
            </label>
            <input
              type="text"
              value={hostOrigin}
              onChange={(e) => setHostOrigin(e.target.value)}
              placeholder="http://192.168.x.x:5173"
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-xs outline-none focus:border-[#C9A24D]"
            />
            {lanAddresses.length > 0 && (
              <p className="mt-1 text-[10px] text-emerald-700">
                Detected Wi-Fi IP: {lanAddresses[0].address} ({lanAddresses[0].name})
              </p>
            )}
          </div>
          <div className="flex items-end md:col-span-3">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2926] disabled:opacity-50"
            >
              <Plus className="h-4 w-4 text-[#C9A24D]" />
              {creating ? 'Generating...' : 'Generate Camera QR'}
            </button>
          </div>
        </div>
      </form>

      {/* Active QR Pairing Display */}
      {activePairing && (
        <div className="rounded-3xl border border-[#C9A24D]/40 bg-white p-6 shadow-md">
          <div className="flex flex-col items-center gap-6 md:flex-row">
            <div className="shrink-0 rounded-2xl border border-[#141413]/10 bg-white p-4 shadow-sm">
              <QRCodeSVG
                value={computedPairingUrl}
                size={196}
                bgColor="#FFFFFF"
                fgColor="#141413"
                level="M"
              />
            </div>
            <div className="flex-1 space-y-3 text-center md:text-left">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A24D]/15 px-3 py-1 text-xs font-bold text-[#A37F33]">
                <QrCode className="h-3.5 w-3.5" />
                Scan With Phone Camera — {activePairing.device.name}
              </div>
              <h4 className="font-display text-2xl font-bold text-[#141413]">
                Ready to Pair Smartphone Rear Camera
              </h4>
              <p className="text-xs leading-relaxed text-[#6D6A64]">
                Open your iPhone or Android camera app and scan this QR code. Note: mobile browsers
                require an <strong>HTTPS</strong> URL (or localhost) for live{' '}
                <code className="font-mono">getUserMedia</code> rear-camera preview; over plain HTTP
                the phone falls back to the native camera capture trigger.
              </p>

              <div className="rounded-xl bg-[#FAF8F5] p-2.5 font-mono text-[11px] text-[#141413] break-all border border-[#141413]/10">
                {computedPairingUrl}
              </div>

              <div className="flex flex-wrap justify-center gap-2.5 md:justify-start">
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2926]"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUrl ? 'Copied Link' : 'Copy Camera Link'}
                </button>
                <a
                  href={computedPairingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 bg-white px-4 py-2 text-xs font-semibold text-[#141413] hover:bg-stone"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Camera Page
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Connected Mobile Phones & Live Transfer Feed */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm">
          <h4 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#141413]">
            Paired Mobile Phones ({devices.length})
          </h4>
          {loading ? (
            <p className="py-6 text-center text-sm text-[#6D6A64]">Loading mobile stations...</p>
          ) : devices.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#6D6A64]">
              No mobile cameras paired yet. Generate a QR code above to connect a phone.
            </p>
          ) : (
            <div className="space-y-3">
              {devices.map((d) => {
                const transfer = liveTransfers[d._id];
                const badge = STATUS_BADGES[d.status] || STATUS_BADGES.offline;
                const StatusIcon = badge.Icon;

                return (
                  <div
                    key={d._id}
                    className="rounded-xl border border-[#141413]/10 bg-[#FAF8F5] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`h-2.5 w-2.5 rounded-full ${badge.dotClass}`} />
                          <p className="text-sm font-bold text-[#141413]">{d.name}</p>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                          >
                            <StatusIcon className="h-3 w-3" />
                            {badge.label}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-xs text-[#6D6A64]">
                          {d.cameraModel} • {d.tokenPrefix}...
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevoke(d._id)}
                        className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50"
                        title="Revoke mobile camera"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {transfer && (
                      <div className="mt-3">
                        <div className="flex justify-between text-xs font-medium text-[#141413]">
                          <span>Uploading {transfer.fileName}</span>
                          <span>{transfer.progress}%</span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#141413]/10">
                          <div
                            className="h-full bg-[#C9A24D] transition-all"
                            style={{ width: `${transfer.progress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {d.status === 'upload_failed' && d.stats?.lastError && (
                      <p className="mt-2 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                        Error: {d.stats.lastError}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#6D6A64]">
                      <span>
                        Uploaded:{' '}
                        <strong className="text-[#141413]">{d.stats?.uploadedCount || 0}</strong>
                      </span>
                      <span>
                        Data:{' '}
                        <strong className="text-[#141413]">
                          {formatBytes(d.stats?.bytesTransferred || 0)}
                        </strong>
                      </span>
                      <span>
                        Failed:{' '}
                        <strong className="text-red-600">{d.stats?.failedCount || 0}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Real-time Mobile Upload Feed */}
        <div className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
              <Radio className="h-4 w-4 text-emerald-600" />
              Mobile Camera Live Feed
            </h4>
            <span className="text-[11px] text-[#6D6A64]">Real-time WebSocket</span>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[#141413]/15 text-center text-xs text-[#6D6A64]">
              <Smartphone className="mb-2 h-6 w-6 text-[#C9A24D]" />
              Scan the QR code with your phone to start shooting live.
              <span className="mt-1 text-[11px]">
                Multiple smartphones can connect and upload simultaneously.
              </span>
            </div>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {recentLogs.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                    item.type === 'error'
                      ? 'bg-red-50 text-red-800'
                      : 'bg-emerald-50/70 text-emerald-900'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {item.type === 'error' ? (
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    )}
                    <span className="truncate">{item.message}</span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono text-[10px] opacity-70">{item.time}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

import { useState, useEffect, useCallback } from 'react';
import {
  Usb,
  Radio,
  Plus,
  Copy,
  Trash2,
  Download,
  AlertCircle,
  CheckCircle2,
  Terminal,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, createSocketConnection, formatBytes } from '../api/client';

const ADAPTER_OPTIONS = [
  {
    value: 'tether-folder',
    label: 'Tether Folder (Canon EOS Utility / Nikon NX / Sony / Lightroom)',
  },
  {
    value: 'digicamcontrol',
    label: 'digiCamControl USB Bridge (Windows PTP/MTP)',
  },
  {
    value: 'gphoto2',
    label: 'libgphoto2 USB Capture (macOS / Linux / WSL2)',
  },
  {
    value: 'simulator',
    label: 'Simulated DSLR Camera (Testing & Demo)',
  },
];

export default function DslrAgentPanel({ event, onPhotoDelivered }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [adapterType, setAdapterType] = useState('tether-folder');
  const [creating, setCreating] = useState(false);
  const [newlyPaired, setNewlyPaired] = useState(null);
  const [liveTransfers, setLiveTransfers] = useState({});
  const [recentLogs, setRecentLogs] = useState([]);

  const loadDevices = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get(`/agent/devices?eventId=${event._id}&deviceType=dslr`);
      setDevices(res.data.devices || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load DSLR agents');
    } finally {
      setLoading(false);
    }
  }, [event._id]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    const socket = createSocketConnection();
    socket.emit('join:event', { eventId: event._id });

    socket.on('agent:status', (payload) => {
      if (payload.eventId !== event._id) return;
      setDevices((prev) =>
        prev.map((d) =>
          d._id === payload.agentId
            ? {
                ...d,
                status: payload.status || d.status,
                cameraModel: payload.cameraModel || d.cameraModel,
                lastHeartbeatAt: payload.lastHeartbeatAt || d.lastHeartbeatAt,
              }
            : d
        )
      );
    });

    socket.on('agent:upload:progress', (payload) => {
      if (payload.eventId !== event._id) return;
      setLiveTransfers((prev) => ({
        ...prev,
        [payload.agentId]: {
          fileName: payload.fileName,
          progress: payload.progress,
          totalBytes: payload.totalBytes,
        },
      }));
    });

    socket.on('agent:upload:complete', (payload) => {
      if (payload.eventId !== event._id) return;
      setLiveTransfers((prev) => {
        const next = { ...prev };
        delete next[payload.agentId];
        return next;
      });
      setRecentLogs((prev) => [
        {
          id: `${Date.now()}-${payload.fileName}`,
          type: 'success',
          message: `${payload.fileName} ${payload.skipped ? '(deduplicated)' : 'delivered live'}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      loadDevices();
      if (onPhotoDelivered && payload.photo) {
        onPhotoDelivered(payload.photo);
      }
    });

    socket.on('agent:upload:error', (payload) => {
      if (payload.eventId !== event._id) return;
      setRecentLogs((prev) => [
        {
          id: `${Date.now()}-${payload.fileName}`,
          type: 'error',
          message: `${payload.fileName}: ${payload.error}`,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 14),
      ]);
      loadDevices();
    });

    return () => {
      socket.disconnect();
    };
  }, [event._id, loadDevices, onPhotoDelivered]);

  const handlePairAgent = async (e) => {
    e.preventDefault();
    if (!name.trim()) return toast.error('Enter a laptop/camera label');
    try {
      setCreating(true);
      const res = await api.post('/agent/devices', {
        name: name.trim(),
        eventId: event._id,
        adapterType,
      });
      setNewlyPaired(res.data);
      setName('');
      await loadDevices();
      toast.success('DSLR Agent paired! Copy or download the agent config below.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to pair DSLR agent');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (deviceId) => {
    try {
      await api.delete(`/agent/devices/${deviceId}`);
      setDevices((prev) => prev.filter((d) => d._id !== deviceId));
      toast.success('DSLR Agent token revoked');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to revoke agent');
    }
  };

  const downloadAgentConfig = () => {
    if (!newlyPaired?.agentConfig) return;
    const blob = new Blob([JSON.stringify(newlyPaired.agentConfig, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aurashot-agent-${event.slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Architecture Explainer Banner */}
      <div className="rounded-2xl border border-[#C9A24D]/30 bg-gradient-to-br from-[#141413] to-[#23201B] p-6 text-white">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-[#C9A24D]/20 px-3 py-1 text-xs font-semibold text-[#E6CC8F]">
              <Usb className="h-3.5 w-3.5" />
              Camera → Laptop Agent → Live Gallery
            </div>
            <h3 className="mt-2 font-display text-2xl font-semibold">
              DSLR Automatic Tethered Upload
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-white/75">
              Connect your Canon, Nikon, Sony, or Fujifilm DSLR to your laptop via USB or Wi-Fi tether.
              Run the local AuraShot DSLR Agent on your laptop — every shutter click is detected, EXIF-tagged,
              deduplicated, and pushed live into <span className="text-[#E6CC8F]">{event.title}</span>.
            </p>
          </div>
          <button
            onClick={loadDevices}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh Status
          </button>
        </div>
      </div>

      {/* Pair New Agent Form */}
      <form
        onSubmit={handlePairAgent}
        className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm"
      >
        <h4 className="text-sm font-bold uppercase tracking-wider text-[#141413]">
          Pair New Laptop / Camera Station
        </h4>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-[#6D6A64]">
              Station Label
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Studio Laptop — Canon EOS R5"
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
            />
          </div>
          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-[#6D6A64]">
              Camera Integration Adapter
            </label>
            <select
              value={adapterType}
              onChange={(e) => setAdapterType(e.target.value)}
              className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm outline-none focus:border-[#C9A24D]"
            >
              {ADAPTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#2A2926] disabled:opacity-50"
            >
              <Plus className="h-4 w-4 text-[#C9A24D]" />
              {creating ? 'Pairing...' : 'Pair Agent'}
            </button>
          </div>
        </div>
      </form>

      {/* Newly Generated Credentials Box */}
      {newlyPaired && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span className="text-sm font-bold">
                Pairing Token Created (shown once — save or download config)
              </span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={downloadAgentConfig}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Config JSON
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(newlyPaired.cliCommand);
                  toast.success('CLI command copied!');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700/30 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy CLI Command
              </button>
            </div>
          </div>

          <div className="mt-3 rounded-xl bg-[#141413] p-3.5 font-mono text-xs text-[#E6CC8F]">
            <div className="flex items-center gap-2 text-white/60 mb-1">
              <Terminal className="h-3.5 w-3.5" />
              Run inside the <span className="text-white">dslr-agent/</span> folder on your laptop:
            </div>
            <div className="break-all select-all">{newlyPaired.cliCommand}</div>
          </div>
        </div>
      )}

      {/* Paired Devices & Live Telemetry */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm">
          <h4 className="mb-3 text-sm font-bold uppercase tracking-wider text-[#141413]">
            Paired DSLR Stations ({devices.length})
          </h4>
          {loading ? (
            <p className="py-6 text-center text-sm text-[#6D6A64]">Loading stations...</p>
          ) : devices.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#6D6A64]">
              No DSLR stations paired for this event yet.
            </p>
          ) : (
            <div className="space-y-3">
              {devices.map((d) => {
                const transfer = liveTransfers[d._id];
                const isOnline = d.status === 'connected' || d.status === 'uploading';
                return (
                  <div
                    key={d._id}
                    className="rounded-xl border border-[#141413]/10 bg-[#FAF8F5] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              isOnline ? 'animate-pulse bg-emerald-500' : 'bg-stone-400'
                            }`}
                          />
                          <p className="text-sm font-bold text-[#141413]">{d.name}</p>
                        </div>
                        <p className="mt-1 font-mono text-xs text-[#6D6A64]">
                          {d.cameraModel} • {d.adapterType} • {d.tokenPrefix}...
                        </p>
                      </div>
                      <button
                        onClick={() => handleRevoke(d._id)}
                        className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50"
                        title="Revoke agent token"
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

                    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-[#6D6A64]">
                      <span>
                        Delivered: <strong className="text-[#141413]">{d.stats?.uploadedCount || 0}</strong>
                      </span>
                      <span>
                        Transferred:{' '}
                        <strong className="text-[#141413]">
                          {formatBytes(d.stats?.bytesTransferred || 0)}
                        </strong>
                      </span>
                      <span>
                        Errors: <strong className="text-red-600">{d.stats?.failedCount || 0}</strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Real-time Transfer Log */}
        <div className="rounded-2xl border border-[#141413]/10 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#141413]">
              <Radio className="h-4 w-4 text-emerald-600" />
              Live Transfer Stream
            </h4>
            <span className="text-[11px] text-[#6D6A64]">WebSocket Telemetry</span>
          </div>

          {recentLogs.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[#141413]/15 text-center text-xs text-[#6D6A64]">
              <Usb className="mb-2 h-6 w-6 text-[#C9A24D]" />
              Waiting for incoming DSLR shutter events...
              <span className="mt-1 text-[11px]">
                Try <code className="rounded bg-stone px-1 py-0.5">npm run simulate</code> in{' '}
                <code className="rounded bg-stone px-1 py-0.5">dslr-agent/</code> to test live!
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

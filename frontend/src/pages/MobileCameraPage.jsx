import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Camera,
  SwitchCamera,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertCircle,
  Wifi,
  WifiOff,
  Grid3x3,
  Smartphone,
  Images,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, resolveMediaUrl, createMobileSocketConnection } from '../api/client';
import { normalizeImageUpload } from '../utils/mediaHelpers';

const STATUS_UI = {
  connected: { label: 'Connected', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' },
  uploading: { label: 'Uploading...', color: 'bg-amber-500/20 text-amber-300 border-amber-400/40' },
  upload_success: { label: 'Upload successful', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' },
  upload_failed: { label: 'Upload failed', color: 'bg-red-500/20 text-red-300 border-red-400/40' },
  offline: { label: 'Disconnected', color: 'bg-white/10 text-white/70 border-white/20' },
};

export default function MobileCameraPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialToken = (searchParams.get('token') || '').trim();

  const [token, setToken] = useState(initialToken);
  const [manualToken, setManualToken] = useState('');
  const [handshake, setHandshake] = useState(null);
  const [pairingError, setPairingError] = useState('');
  const [pairingLoading, setPairingLoading] = useState(Boolean(initialToken));

  const [connStatus, setConnStatus] = useState('offline');
  const [album, setAlbum] = useState('Mobile Live');
  const [showGrid, setShowGrid] = useState(true);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const socketRef = useRef(null);

  const [facingMode, setFacingMode] = useState('environment'); // Rear camera default
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const [capturedFile, setCapturedFile] = useState(null);
  const [capturedPreview, setCapturedPreview] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedSession, setUploadedSession] = useState([]);

  const isSecureOrigin =
    typeof window !== 'undefined' &&
    (window.isSecureContext ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [stopCamera]);

  useEffect(() => {
    return () => {
      if (capturedPreview && capturedPreview.startsWith('blob:')) {
        URL.revokeObjectURL(capturedPreview);
      }
    };
  }, [capturedPreview]);

  const startCamera = useCallback(
    async (modeOverride) => {
      const targetFacing = modeOverride || facingMode;
      setCameraError('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          !isSecureOrigin
            ? 'Live in-browser camera preview requires HTTPS over Wi-Fi. Tap "Open Phone Rear Camera" below to shoot and upload directly over HTTP, or start Vite with `npm run dev:https`.'
            : 'Camera API unavailable in this browser. Use "Open Phone Rear Camera" below to shoot and upload.'
        );
        return;
      }

      stopCamera();
      setCapturedFile(null);
      setCapturedPreview('');
      setCameraStarting(true);

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch (innerErr) {
          if (innerErr?.name === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } else {
            throw innerErr;
          }
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
      } catch (err) {
        const msg =
          err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
            ? 'Camera permission denied. Allow camera access in browser settings or use Native Camera below.'
            : err.name === 'NotFoundError'
            ? 'No camera found. You can still select or shoot via Native Camera below.'
            : err.name === 'NotReadableError'
            ? 'Camera is busy in another app. Close it or use Native Camera below.'
            : 'Could not open live camera preview. Use Native Camera below on non-HTTPS Wi-Fi networks.';
        setCameraError(msg);
      } finally {
        setCameraStarting(false);
      }
    },
    [facingMode, isSecureOrigin, stopCamera]
  );

  // Pair mobile device & open WebSocket
  useEffect(() => {
    if (!token) {
      setPairingLoading(false);
      return;
    }

    let cancelled = false;
    setPairingLoading(true);
    setPairingError('');

    const cameraLabel = /iPhone|iPad/i.test(navigator.userAgent)
      ? 'iPhone Camera'
      : /Android/i.test(navigator.userAgent)
      ? 'Android Phone Camera'
      : 'Mobile Web Camera';

    api
      .get('/mobile-camera/handshake', {
        headers: { 'x-mobile-token': token },
        params: { cameraModel: cameraLabel },
      })
      .then((res) => {
        if (cancelled) return;
        setHandshake(res.data);
        setConnStatus('connected');

        const socket = createMobileSocketConnection(token);
        socketRef.current = socket;

        socket.on('connect', () => {
          setConnStatus('connected');
          socket.emit('mobile:status', {
            status: 'connected',
            cameraModel: cameraLabel,
          });
        });

        socket.on('disconnect', () => {
          setConnStatus('offline');
        });

        // Automatically open rear camera once paired
        startCamera('environment');
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err.response
          ? err.response.data?.error || 'Invalid or expired pairing QR token'
          : `Unable to reach AuraShot server (${err.message || 'Network error'}). Make sure your phone and laptop are on the same Wi-Fi.`;
        setPairingError(msg);
        setConnStatus('offline');
      })
      .finally(() => {
        if (!cancelled) setPairingLoading(false);
      });

    return () => {
      cancelled = true;
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [token, startCamera]);

  const handleSwitchCamera = () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    if (cameraActive) {
      startCamera(nextMode);
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      toast.error('Camera feed is not ready yet');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          toast.error('Failed to capture photo');
          return;
        }
        const fileName = `MOB_${Date.now()}.jpg`;
        const file = new File([blob], fileName, { type: 'image/jpeg' });
        setCapturedFile(file);
        setCapturedPreview(URL.createObjectURL(blob));
        stopCamera();
      },
      'image/jpeg',
      0.92
    );
  };

  const handleNativeCameraInput = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    stopCamera();
    const file = await normalizeImageUpload(rawFile, { maxDimension: 2560, quality: 0.9 });
    setCapturedFile(file || rawFile);
    setCapturedPreview(URL.createObjectURL(file || rawFile));
  };

  const handleRetake = () => {
    setCapturedFile(null);
    setCapturedPreview('');
    startCamera(facingMode);
  };

  const handleUploadPhoto = async () => {
    if (!capturedFile || !token) return;

    const uploadFile =
      capturedFile.type ||
      !/\.(jpe?g|png|webp)$/i.test(capturedFile.name || '')
        ? capturedFile
        : new File([capturedFile], capturedFile.name || `MOB_${Date.now()}.jpg`, {
            type: /\.png$/i.test(capturedFile.name)
              ? 'image/png'
              : /\.webp$/i.test(capturedFile.name)
              ? 'image/webp'
              : 'image/jpeg',
          });

    const fd = new FormData();
    fd.append('photo', uploadFile);
    fd.append('album', album);
    fd.append(
      'cameraModel',
      facingMode === 'environment' ? 'Smartphone Rear Camera' : 'Smartphone Front Camera'
    );

    try {
      setUploading(true);
      setUploadProgress(0);
      setConnStatus('uploading');

      const res = await api.post('/mobile-camera/upload', fd, {
        headers: { 'x-mobile-token': token },
        onUploadProgress: (evt) => {
          const pct = evt.total ? Math.round((evt.loaded / evt.total) * 100) : 50;
          setUploadProgress(pct);
          if (socketRef.current?.connected) {
            socketRef.current.emit('mobile:upload:progress', {
              fileName: capturedFile.name,
              progress: pct,
            });
          }
        },
      });

      setConnStatus('upload_success');
      toast.success('Photo uploaded to live event gallery!');
      if (res.data?.photo) {
        setUploadedSession((prev) => [res.data.photo, ...prev.slice(0, 7)]);
      }

      setCapturedFile(null);
      setCapturedPreview('');
      startCamera(facingMode);
    } catch (err) {
      setConnStatus('upload_failed');
      toast.error(err.response?.data?.error || 'Upload failed');
    } finally {
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleTokenSubmit = (e) => {
    e.preventDefault();
    if (!manualToken.trim()) return;
    setToken(manualToken.trim());
    setSearchParams({ token: manualToken.trim() });
  };

  const statusMeta = STATUS_UI[connStatus] || STATUS_UI.offline;

  if (!token) {
    return (
      <div className="flex min-h-[calc(100vh-70px)] items-center justify-center bg-[#141413] px-4 text-white">
        <form
          onSubmit={handleTokenSubmit}
          className="w-full max-w-md rounded-3xl border border-white/15 bg-[#1E1C1A] p-7 text-center shadow-2xl"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#C9A24D]/20 text-[#E6CC8F]">
            <Smartphone className="h-7 w-7" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold">Mobile Camera Pairing</h1>
          <p className="mt-1.5 text-xs text-white/70">
            Scan the QR code displayed in the Photographer Studio &rarr; Connect Mobile Camera tab,
            or paste your pairing token below.
          </p>
          <input
            type="text"
            required
            value={manualToken}
            onChange={(e) => setManualToken(e.target.value)}
            placeholder="as_mob_..."
            className="mt-5 w-full rounded-xl border border-white/20 bg-black/40 px-4 py-3 font-mono text-xs text-white outline-none focus:border-[#C9A24D]"
          />
          <button
            type="submit"
            className="mt-4 w-full rounded-2xl bg-[#C9A24D] py-3 text-sm font-bold text-[#141413]"
          >
            Connect Phone Camera
          </button>
        </form>
      </div>
    );
  }

  if (pairingLoading) {
    return (
      <div className="flex min-h-[calc(100vh-70px)] flex-col items-center justify-center bg-[#141413] text-white">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
        <p className="mt-4 text-sm text-white/80">Pairing mobile camera station...</p>
      </div>
    );
  }

  if (pairingError) {
    return (
      <div className="flex min-h-[calc(100vh-70px)] items-center justify-center bg-[#141413] px-4 text-white">
        <div className="max-w-md rounded-3xl border border-red-400/30 bg-[#1E1C1A] p-8 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-red-400" />
          <h2 className="mt-3 font-display text-2xl font-bold">Pairing Failed</h2>
          <p className="mt-2 text-xs text-white/75">{pairingError}</p>
        </div>
      </div>
    );
  }

  const albums = Array.from(new Set(['Mobile Live', ...(handshake?.event?.albums || [])]));

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#0E0D0C] text-white pb-10">
      {/* Top Camera Telemetry Header */}
      <div className="border-b border-white/10 bg-[#141413] px-4 py-3">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold text-[#E6CC8F]">
              {handshake?.event?.title}
            </p>
            <p className="truncate text-[11px] text-white/70">
              {handshake?.device?.name} • {handshake?.photographer?.name}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${statusMeta.color}`}
            >
              {connStatus === 'offline' ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <Wifi className="h-3 w-3" />
              )}
              {statusMeta.label}
            </span>
          </div>
        </div>
      </div>

      {/* Main Viewfinder & Controls */}
      <div className="mx-auto max-w-3xl px-3 pt-4 sm:px-6">
        {/* Album & Grid Bar */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <select
            value={album}
            onChange={(e) => setAlbum(e.target.value)}
            className="rounded-xl border border-white/15 bg-[#1C1B19] px-3 py-2 text-xs font-semibold text-white outline-none focus:border-[#C9A24D]"
          >
            {albums.map((alb) => (
              <option key={alb} value={alb}>
                Album: {alb}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                showGrid
                  ? 'border-[#C9A24D]/60 bg-[#C9A24D]/20 text-[#E6CC8F]'
                  : 'border-white/15 bg-[#1C1B19] text-white/70'
              }`}
              title="Toggle Rule-of-Thirds Grid"
            >
              <Grid3x3 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleSwitchCamera}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1C1B19] px-3 py-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              <SwitchCamera className="h-4 w-4 text-[#C9A24D]" />
              {facingMode === 'environment' ? 'Rear' : 'Front'}
            </button>
          </div>
        </div>

        {/* Camera Preview / Photo Review Frame */}
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-3xl border border-white/15 bg-black shadow-2xl sm:aspect-[4/3]">
          {capturedPreview ? (
            <img
              src={capturedPreview}
              alt="Captured mobile preview"
              className="h-full w-full object-contain bg-black"
            />
          ) : (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${
                facingMode === 'user' ? 'scale-x-[-1]' : ''
              } ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
            />
          )}

          {/* Optional Rule-of-Thirds Photography Grid */}
          {cameraActive && !capturedPreview && showGrid && (
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/10" />
              ))}
            </div>
          )}

          {/* Camera Off / Permission Needed State */}
          {!cameraActive && !capturedPreview && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <Camera className="h-12 w-12 text-[#C9A24D]" />
              <p className="mt-3 font-display text-xl font-bold">Rear Camera Ready</p>
              <p className="mt-1 max-w-xs text-xs text-white/70">
                {isSecureOrigin
                  ? `Allow camera access to shoot live into ${handshake?.event?.title}.`
                  : `HTTP Wi-Fi detected: tap below to shoot directly with your phone's rear camera into ${handshake?.event?.title}.`}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {isSecureOrigin ? (
                  <button
                    type="button"
                    onClick={() => startCamera(facingMode)}
                    disabled={cameraStarting}
                    className="rounded-2xl bg-[#C9A24D] px-6 py-3 text-xs font-bold text-[#141413]"
                  >
                    {cameraStarting ? 'Opening Camera...' : 'Open Rear Camera'}
                  </button>
                ) : (
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-[#C9A24D] px-6 py-3 text-xs font-bold text-[#141413]">
                    <Smartphone className="h-4 w-4" />
                    Open Phone Rear Camera
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      capture="environment"
                      onChange={handleNativeCameraInput}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Uploading Overlay */}
          {uploading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm">
              <div className="h-12 w-12 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
              <p className="mt-3 font-display text-lg font-bold text-[#E6CC8F]">
                Uploading to Live Gallery... {uploadProgress}%
              </p>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/15 p-3 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Shutter / Confirm / Retake Controls */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {!capturedPreview ? (
            <>
              {cameraActive && (
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#C9A24D] px-6 py-4 text-sm font-bold text-[#141413] shadow-lg active:scale-95"
                >
                  <Camera className="h-5 w-5" />
                  Capture Photo
                </button>
              )}

              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-white/20 bg-[#1C1B19] px-5 py-4 text-xs font-semibold text-white hover:bg-white/10">
                <Smartphone className="h-4 w-4 text-[#C9A24D]" />
                Native Camera
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={handleNativeCameraInput}
                  className="hidden"
                />
              </label>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleRetake}
                disabled={uploading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-white/25 bg-[#1C1B19] px-5 py-4 text-sm font-bold text-white disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleUploadPhoto}
                disabled={uploading}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-6 py-4 text-sm font-bold text-[#141413] shadow-lg disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {uploading ? `Uploading ${uploadProgress}%` : 'Upload Photo'}
              </button>
            </>
          )}
        </div>

        {/* Session Delivered Photos Strip */}
        {uploadedSession.length > 0 && (
          <div className="mt-7 rounded-2xl border border-white/10 bg-[#141413] p-4">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Delivered from this phone ({uploadedSession.length})
              </span>
              <span className="flex items-center gap-1 text-white/60">
                <Images className="h-3.5 w-3.5" />
                Live in gallery
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {uploadedSession.map((p) => (
                <img
                  key={p._id}
                  src={resolveMediaUrl(p.thumbUrl)}
                  alt={p.originalName}
                  className="aspect-square w-full rounded-xl object-cover border border-white/10"
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

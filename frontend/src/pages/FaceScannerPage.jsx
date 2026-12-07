import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  Camera,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Lock,
  AlertCircle,
  CheckCircle2,
  Download,
  CheckSquare,
  Square,
  SwitchCamera,
  ScanFace,
  ArrowLeft,
  Calendar,
  MapPin,
  Eye,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api, resolveMediaUrl, getApiErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PhotoLightbox from '../components/PhotoLightbox';
import OtpVerificationPanel from '../components/OtpVerificationPanel';
import PhoneCountryInput from '../components/PhoneCountryInput';
import { normalizeMobileInput } from '../utils/phone';
import {
  ensureFaceDetectorLoaded,
  detectFacesInElement,
  detectFacesInVideoFrame,
  captureValidatedSelfieFromVideo,
  drawFaceDetectionsOnCanvas,
} from '../utils/faceDetector';

const SCAN_STEPS = [
  'Uploading selfie over encrypted request...',
  'Detecting facial landmarks & 128-D vector...',
  'Comparing against selected event photos only...',
];

const CAMERA_STATUS_UI = {
  idle: {
    label: 'Camera idle',
    badgeClass: 'bg-black/75 text-white/85',
  },
  initializing: {
    label: 'Initializing camera...',
    badgeClass: 'bg-amber-900/90 text-amber-100',
  },
  camera_ready: {
    label: 'Camera ready — starting face detection...',
    badgeClass: 'bg-black/80 text-[#E6CC8F]',
  },
  face_detected: {
    label: 'Face detected • Ready to capture',
    badgeClass: 'bg-emerald-900/90 text-emerald-100',
  },
  no_face: {
    label: 'Face not detected',
    badgeClass: 'bg-amber-950/90 text-amber-200',
  },
  error: {
    label: 'Camera error',
    badgeClass: 'bg-red-900/90 text-red-100',
  },
};

async function normalizeMobileSelfie(file) {
  if (!file) return null;
  // Compress large native phone camera selfies (>2MB) to a crisp <=1600px JPEG so it uploads fast & stays under 6MB
  if (file.size <= 2 * 1024 * 1024 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(objectUrl);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          resolve(new File([blob], `selfie-${Date.now()}.jpg`, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        0.92
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export default function FaceScannerPage() {
  const { slug: routeSlug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryEventSlug = searchParams.get('event') || '';
  const qrKey = searchParams.get('k') || '';

  const {
    user,
    login,
    requestLoginOtp,
    resendLoginOtp,
    verifyLoginOtp,
  } = useAuth();

  // Event selection & authorization state
  const [eventsList, setEventsList] = useState([]);
  const [selectedSlug, setSelectedSlug] = useState(routeSlug || queryEventSlug || '');
  const [manualSlugInput, setManualSlugInput] = useState('');
  const [event, setEvent] = useState(null);
  const [eventLoading, setEventLoading] = useState(false);
  const [eventError, setEventError] = useState('');
  const [requiresPin, setRequiresPin] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [eventAccessToken, setEventAccessToken] = useState('');
  const activeSlugRef = useRef(routeSlug || queryEventSlug || '');
  const activeEventIdRef = useRef('');

  // Inline quick guest auth state (when !user)
  const [authMode, setAuthMode] = useState('register'); // 'register' (Quick OTP Pass) | 'login' (Existing Account)
  const [existingLoginMethod, setExistingLoginMethod] = useState('email_otp'); // 'email_otp' | 'sms_otp' | 'password'
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestCountryCode, setGuestCountryCode] = useState('+91');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestChannel, setGuestChannel] = useState('email'); // 'email' | 'sms'
  const [guestPassword, setGuestPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [guestResending, setGuestResending] = useState(false);
  const [guestOtpChallenge, setGuestOtpChallenge] = useState(null);
  const [guestOtpError, setGuestOtpError] = useState('');

  // Camera & selfie capture state
  const videoRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const frameCanvasRef = useRef(null);
  const previewImgRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRequestIdRef = useRef(0);
  const resultsRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('idle'); // idle | initializing | camera_ready | face_detected | no_face | error
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState('user');
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState('');
  const [selfieFile, setSelfieFile] = useState(null);

  // Real-time browser face detection state
  const [modelStatus, setModelStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const [modelError, setModelError] = useState('');
  const [detectedFacesCount, setDetectedFacesCount] = useState(0);
  const [detectedConfidence, setDetectedConfidence] = useState(0);

  // Consent & AI matching state
  const [consentChecked, setConsentChecked] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanStepIdx, setScanStepIdx] = useState(0);
  const [scanError, setScanError] = useState('');
  const [selfieNotice, setSelfieNotice] = useState('');
  const [scanStats, setScanStats] = useState(null);
  const [aiProfile, setAiProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);

  // Private "My Photos" gallery interaction state
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(null);

  const isSecureOrigin =
    typeof window !== 'undefined' &&
    (window.isSecureContext ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const clearOverlayCanvas = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const stopCameraTracksOnly = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore already-stopped track
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // ignore pause errors
      }
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(
    ({ preserveStatus = false } = {}) => {
      cameraRequestIdRef.current += 1;
      stopCameraTracksOnly();
      clearOverlayCanvas();
      setDetectedFacesCount(0);
      setDetectedConfidence(0);
      setCameraActive(false);
      setCameraStarting(false);
      if (!preserveStatus) {
        setCameraStatus('idle');
      }
    },
    [clearOverlayCanvas, stopCameraTracksOnly]
  );

  const initBrowserFaceModel = useCallback(async () => {
    setModelStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setModelError('');
    try {
      await ensureFaceDetectorLoaded();
      setModelStatus('ready');
      return true;
    } catch (err) {
      setModelStatus('error');
      setModelError(
        err?.message || 'Face detection model failed to load. Please refresh and retry.'
      );
      return false;
    }
  }, []);

  useEffect(() => {
    initBrowserFaceModel();
  }, [initBrowserFaceModel]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Cleanup captured object URL on change/unmount
  useEffect(() => {
    return () => {
      if (capturedPreviewUrl && capturedPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(capturedPreviewUrl);
      }
    };
  }, [capturedPreviewUrl]);

  // Load live events (including PIN-protected events) for selector
  useEffect(() => {
    api
      .get('/events?scope=scanner')
      .then((res) => {
        const list = res.data.events || [];
        setEventsList(list);
        if (!routeSlug && !queryEventSlug && list.length > 0) {
          const preferred = list.find((ev) => (ev.photoCount || 0) > 0) || list[0];
          setSelectedSlug((prev) => {
            if (prev) return prev;
            activeSlugRef.current = preferred.slug;
            return preferred.slug;
          });
        }
      })
      .catch(() => {});
  }, [routeSlug, queryEventSlug]);

  const handleEventSelect = useCallback(
    (nextSlug) => {
      activeSlugRef.current = nextSlug;
      activeEventIdRef.current = '';
      setSelectedSlug(nextSlug);
      setEvent(null);
      setEventError('');
      setRequiresPin(false);
      setPinInput('');
      setEventAccessToken('');
      setAiProfile(null);
      setScanStats(null);
      setScanError('');
      setSelfieNotice('');
      setSelectedIds(new Set());
      setLightboxIndex(null);

      if (!routeSlug) {
        if (nextSlug) {
          setSearchParams({ event: nextSlug, ...(qrKey ? { k: qrKey } : {}) }, { replace: true });
        } else {
          setSearchParams({}, { replace: true });
        }
      }
    },
    [qrKey, routeSlug, setSearchParams]
  );

  // Sync URL route slug changes cleanly
  useEffect(() => {
    if (routeSlug && routeSlug !== selectedSlug) {
      handleEventSelect(routeSlug);
    }
  }, [routeSlug, selectedSlug, handleEventSelect]);

  // Load selected event details & QR/PIN authorization
  const loadSelectedEvent = useCallback(async () => {
    const targetSlug = selectedSlug;
    activeSlugRef.current = targetSlug;
    if (!targetSlug) {
      activeEventIdRef.current = '';
      setEvent(null);
      return;
    }
    try {
      setEventLoading(true);
      setEventError('');
      const res = await api.get(`/events/access/${targetSlug}`, {
        params: qrKey ? { k: qrKey } : {},
      });
      if (activeSlugRef.current !== targetSlug) return;
      activeEventIdRef.current = res.data.event?._id || '';
      setEvent(res.data.event);
      setRequiresPin(Boolean(res.data.requiresPin));
      setEventAccessToken(res.data.eventAccessToken || '');
    } catch (err) {
      if (activeSlugRef.current !== targetSlug) return;
      activeEventIdRef.current = '';
      setEvent(null);
      setEventError(err.response?.data?.error || 'Could not load selected event');
    } finally {
      if (activeSlugRef.current === targetSlug) {
        setEventLoading(false);
      }
    }
  }, [selectedSlug, qrKey]);

  useEffect(() => {
    loadSelectedEvent();
  }, [loadSelectedEvent]);

  // Load existing private AI profile strictly for the currently selected event
  const loadMyFaceProfile = useCallback(async () => {
    const targetEventId = event?._id;
    setAiProfile(null);
    setScanStats(null);
    setSelfieNotice('');
    if (!targetEventId || !user || requiresPin) {
      return;
    }
    try {
      setProfileLoading(true);
      const res = await api.get(`/events/${targetEventId}/face-match/me`);
      if (activeEventIdRef.current !== targetEventId) return;
      setAiProfile(res.data);
      setScanStats(res.data.stats || null);
    } catch {
      if (activeEventIdRef.current === targetEventId) {
        setAiProfile(null);
      }
    } finally {
      if (activeEventIdRef.current === targetEventId) {
        setProfileLoading(false);
      }
    }
  }, [event?._id, user, requiresPin]);

  useEffect(() => {
    loadMyFaceProfile();
  }, [loadMyFaceProfile]);

  // Advance scanning progress step animation while request is running
  useEffect(() => {
    if (!scanning) {
      setScanStepIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setScanStepIdx((prev) => Math.min(SCAN_STEPS.length - 1, prev + 1));
    }, 1100);
    return () => clearInterval(timer);
  }, [scanning]);

  const startCamera = useCallback(
    async (modeOverride) => {
      const targetFacing = modeOverride || facingMode;
      setCameraError('');
      setScanError('');
      setSelfieNotice('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraStatus('error');
        setCameraError(
          !isSecureOrigin
            ? 'Live browser camera requires HTTPS on Wi-Fi IP addresses. Tap "Take Selfie (Phone Camera)" below or run the frontend with HTTPS (`npm run dev:https`).'
            : 'Browser camera API is unavailable. Tap "Take Selfie (Phone Camera)" or upload a selfie file below.'
        );
        return;
      }

      // Cancel any in-flight camera acquisition and cleanly stop previous tracks
      const requestId = cameraRequestIdRef.current + 1;
      cameraRequestIdRef.current = requestId;
      stopCameraTracksOnly();
      clearOverlayCanvas();
      setDetectedFacesCount(0);
      setDetectedConfidence(0);
      setCameraActive(false);
      setCapturedPreviewUrl('');
      setSelfieFile(null);
      setCameraStarting(true);
      setCameraStatus('initializing');

      if (modelStatus !== 'ready') {
        initBrowserFaceModel();
      }

      try {
        const isMobileUa =
          typeof navigator !== 'undefined' &&
          /Android|webOS|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: isMobileUa ? 640 : 960 },
              height: { ideal: isMobileUa ? 480 : 720 },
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

        // If another request started or component unmounted while awaiting permission, release immediately
        if (requestId !== cameraRequestIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTracks = stream.getVideoTracks();
        if (!videoTracks.length) {
          stream.getTracks().forEach((t) => t.stop());
          throw new Error('No video track available from camera stream');
        }

        videoTracks[0].addEventListener('ended', () => {
          if (requestId !== cameraRequestIdRef.current) return;
          setCameraError('Camera disconnected temporarily. Click Open Camera to reconnect.');
          setCameraStatus('error');
          stopCamera({ preserveStatus: true });
        });

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (!videoEl) {
          throw new Error('Camera video element failed to initialize');
        }

        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});

        // Wait until first decoded video frame has valid non-zero dimensions before starting detection
        if (videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
              cleanup();
              reject(new Error('Camera stream timed out before producing video frames'));
            }, 6000);
            const onReady = () => {
              if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
                cleanup();
                resolve();
              }
            };
            const cleanup = () => {
              clearTimeout(timeout);
              videoEl.removeEventListener('loadeddata', onReady);
              videoEl.removeEventListener('canplay', onReady);
              videoEl.removeEventListener('loadedmetadata', onReady);
            };
            videoEl.addEventListener('loadeddata', onReady);
            videoEl.addEventListener('canplay', onReady);
            videoEl.addEventListener('loadedmetadata', onReady);
          });
        }

        if (requestId !== cameraRequestIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        setCameraActive(true);
        setCameraStatus('camera_ready');
      } catch (err) {
        if (requestId !== cameraRequestIdRef.current) return;
        stopCameraTracksOnly();
        setCameraActive(false);
        setCameraStatus('error');
        const msg =
          err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError'
            ? 'Camera permission was denied. Allow camera access in browser site settings, or use "Take Selfie (Phone Camera)" below.'
            : err.name === 'NotFoundError'
            ? 'No camera device found on this device. You can upload a selfie photo instead.'
            : err.name === 'NotReadableError'
            ? 'Camera is currently in use by another app. Close the other app or upload a selfie below.'
            : err.name === 'SecurityError'
            ? 'Live browser camera requires HTTPS on mobile Wi-Fi. Use "Take Selfie (Phone Camera)" below or start HTTPS dev mode.'
            : err.message || 'Unable to open live camera. Use "Take Selfie (Phone Camera)" or upload a selfie photo below.';
        setCameraError(msg);
      } finally {
        if (requestId === cameraRequestIdRef.current) {
          setCameraStarting(false);
        }
      }
    },
    [
      clearOverlayCanvas,
      facingMode,
      initBrowserFaceModel,
      isSecureOrigin,
      modelStatus,
      stopCamera,
      stopCameraTracksOnly,
    ]
  );

  // Continuous real-time face detection on active video stream
  useEffect(() => {
    if (!cameraActive || capturedPreviewUrl || modelStatus !== 'ready') {
      return undefined;
    }

    let cancelled = false;
    let timerId = null;
    let inFlight = false;

    const runDetectionFrame = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = overlayCanvasRef.current;
      const track = streamRef.current?.getVideoTracks?.()[0];

      if (track && track.readyState !== 'live') {
        setCameraError('Camera disconnected temporarily. Click Open Camera to reconnect.');
        setCameraStatus('error');
        stopCamera({ preserveStatus: true });
        return;
      }

      if (
        video &&
        canvas &&
        video.readyState >= 2 &&
        !video.paused &&
        !video.ended &&
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        !inFlight
      ) {
        inFlight = true;
        try {
          if (!frameCanvasRef.current && typeof document !== 'undefined') {
            frameCanvasRef.current = document.createElement('canvas');
          }
          const result = await detectFacesInVideoFrame(video, frameCanvasRef.current, {
            maxFrameDimension: 480,
            inputSize: 320,
            scoreThreshold: 0.3,
            minConfidence: 0.34,
          });
          if (!cancelled && overlayCanvasRef.current && videoRef.current) {
            if (!result.frameValid) {
              clearOverlayCanvas();
              setDetectedFacesCount(0);
              setDetectedConfidence(0);
              if (result.reason === 'corrupted_or_blank') {
                setCameraStatus('camera_ready');
              }
            } else {
              const { detections } = result;
              drawFaceDetectionsOnCanvas(
                overlayCanvasRef.current,
                detections,
                videoRef.current.videoWidth,
                videoRef.current.videoHeight,
                facingMode === 'user'
              );
              setDetectedFacesCount(detections.length);
              if (detections.length > 0) {
                setDetectedConfidence(
                  Math.round(Math.max(...detections.map((d) => d.score || 0)) * 100)
                );
                setCameraStatus('face_detected');
              } else {
                setDetectedConfidence(0);
                setCameraStatus('no_face');
              }
            }
          }
        } catch {
          // Ignore single transient frame error and continue loop
        } finally {
          inFlight = false;
        }
      }

      if (!cancelled) {
        timerId = setTimeout(() => {
          requestAnimationFrame(runDetectionFrame);
        }, 120);
      }
    };

    const rafInit = requestAnimationFrame(runDetectionFrame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafInit);
      if (timerId) clearTimeout(timerId);
    };
  }, [cameraActive, capturedPreviewUrl, modelStatus, facingMode, stopCamera]);

  // Run face detection overlay on captured or uploaded selfie preview image
  const detectFacesInPreviewImage = useCallback(async () => {
    const img = previewImgRef.current;
    const canvas = overlayCanvasRef.current;
    if (!img || !canvas || !img.naturalWidth || !img.naturalHeight) return;
    try {
      if (modelStatus !== 'ready') {
        const ok = await initBrowserFaceModel();
        if (!ok) return;
      }
      const detections = await detectFacesInElement(img, {
        preferAccurate: true,
        minConfidence: 0.28,
        inputSize: 416,
        scoreThreshold: 0.25,
      });
      if (overlayCanvasRef.current && previewImgRef.current) {
        drawFaceDetectionsOnCanvas(
          overlayCanvasRef.current,
          detections,
          previewImgRef.current.naturalWidth,
          previewImgRef.current.naturalHeight,
          false
        );
        setDetectedFacesCount(detections.length);
        setDetectedConfidence(
          detections.length > 0
            ? Math.round(Math.max(...detections.map((d) => d.score || 0)) * 100)
            : 0
        );
      }
    } catch {
      // Non-fatal: server AI engine will still process captured selfie
    }
  }, [initBrowserFaceModel, modelStatus]);

  const handleSwitchCamera = () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    if (cameraActive) {
      startCamera(nextFacing);
    }
  };

  const handleCaptureSelfie = async () => {
    const video = videoRef.current;
    if (!cameraActive || !video || !video.videoWidth || !video.videoHeight) {
      toast.error('Camera stream is not ready yet');
      return;
    }
    if (modelStatus !== 'ready' || detectedFacesCount < 1) {
      toast.error('No valid face detected yet. Center your face inside the guide first.');
      return;
    }

    try {
      const { file, previewUrl } = await captureValidatedSelfieFromVideo(video, {
        maxDimension: 960,
        quality: 0.92,
      });
      setSelfieFile(file);
      setCapturedPreviewUrl(previewUrl);
      stopCamera();
    } catch (err) {
      toast.error(err?.message || 'Failed to capture selfie frame');
    }
  };

  const handleRetake = () => {
    setSelfieFile(null);
    setCapturedPreviewUrl('');
    setScanError('');
    startCamera();
  };

  const handleFileFallback = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    stopCamera();
    setScanError('');
    const processed = await normalizeMobileSelfie(rawFile);
    setSelfieFile(processed);
    setCapturedPreviewUrl(URL.createObjectURL(processed));
  };

  const handlePinVerify = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post(`/events/access/${selectedSlug}/verify-pin`, { pin: pinInput });
      setEvent(res.data.event);
      setRequiresPin(false);
      setEventAccessToken(res.data.eventAccessToken);
      toast.success('Event unlocked!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Incorrect event PIN');
    }
  };

  const handleInlineAuth = async (e) => {
    e.preventDefault();
    setGuestOtpError('');
    try {
      setAuthBusy(true);
      if (authMode === 'login' && existingLoginMethod === 'password') {
        await login(guestEmail, guestPassword);
        toast.success('Signed in! Your private AI gallery is ready.');
        return;
      }

      const activeChannel =
        authMode === 'register'
          ? guestChannel
          : existingLoginMethod === 'email_otp'
          ? 'email'
          : 'sms';

      let normalizedPhone = '';
      if (activeChannel === 'sms') {
        const check = normalizeMobileInput(guestPhone, guestCountryCode);
        if (!check.valid) {
          toast.error(check.error);
          return;
        }
        normalizedPhone = check.normalized;
      }

      const challenge = await requestLoginOtp({
        channel: activeChannel,
        email: activeChannel === 'email' ? guestEmail : '',
        phone: normalizedPhone,
        countryCode: guestCountryCode === 'CUSTOM' ? '' : guestCountryCode,
        autoCreateGuest: authMode === 'register',
        name: guestName,
      });
      setGuestOtpChallenge(challenge);
      toast.success(challenge.message);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Authentication failed'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleInlineVerifyOtp = async (otpCode) => {
    if (!guestOtpChallenge?.challengeId) return;
    setGuestOtpError('');
    try {
      setAuthBusy(true);
      await verifyLoginOtp({
        challengeId: guestOtpChallenge.challengeId,
        otp: otpCode,
      });
      setGuestOtpChallenge(null);
      toast.success('OTP verified! Your private AI gallery is ready.');
    } catch (err) {
      const msg = getApiErrorMessage(err, 'OTP verification failed');
      setGuestOtpError(msg);
      toast.error(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleInlineResendOtp = async () => {
    if (!guestOtpChallenge?.challengeId) return;
    setGuestOtpError('');
    try {
      setGuestResending(true);
      const updated = await resendLoginOtp(guestOtpChallenge.challengeId);
      setGuestOtpChallenge({
        ...updated,
        purpose: updated.purpose || guestOtpChallenge.purpose,
      });
      toast.success(updated.message);
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Could not resend OTP yet');
      setGuestOtpError(msg);
      toast.error(msg);
    } finally {
      setGuestResending(false);
    }
  };

  const handleQuickDemoGuest = async () => {
    try {
      setAuthBusy(true);
      await login('guest@aurashot.in', 'Guest@1234');
      toast.success('Signed in as Demo Guest');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Demo sign-in unavailable'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleScanSelfie = async (e) => {
    e.preventDefault();
    setScanError('');
    setSelfieNotice('');

    const targetEventId = event?._id;
    const targetEventTitle = event?.title;
    if (!targetEventId) return toast.error('Please select an event first');
    if (!consentChecked) {
      setScanError('Please confirm consent before scanning your selfie.');
      return;
    }
    if (!selfieFile) {
      setScanError('Please capture a selfie with your camera or upload a photo first.');
      return;
    }

    const fd = new FormData();
    fd.append('selfie', selfieFile);
    fd.append('consent', 'true');
    if (qrKey) fd.append('k', qrKey);

    try {
      setScanning(true);
      const res = await api.post(`/events/${targetEventId}/face-match/selfie`, fd, {
        headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
      });
      if (activeEventIdRef.current !== targetEventId) return;

      setAiProfile(res.data);
      setScanStats(res.data.stats || null);
      setSelectedIds(new Set());

      if ((res.data.selfieFacesCount || 0) > 1) {
        setSelfieNotice(
          `${res.data.selfieFacesCount} faces detected in your selfie — matched using the primary foreground face. Capture a solo selfie for highest precision.`
        );
      }

      if (res.data.stats?.totalEventPhotos === 0) {
        toast(`No photos uploaded to ${targetEventTitle} yet.`);
      } else if (res.data.matchedCount > 0) {
        toast.success(`Found ${res.data.matchedCount} matching photos in ${targetEventTitle}!`);
      } else {
        toast('Scan complete — no matching photos found yet.');
      }
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      if (activeEventIdRef.current !== targetEventId) return;
      const msg = err.response?.data?.error || 'AI face recognition failed. Please try again.';
      setScanError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  };

  const handleRematch = async () => {
    const targetEventId = event?._id;
    if (!targetEventId) return;
    try {
      setScanning(true);
      setScanError('');
      const res = await api.post(
        `/events/${targetEventId}/face-match/rematch`,
        qrKey ? { k: qrKey } : {},
        {
          headers: eventAccessToken ? { 'x-event-access': eventAccessToken } : {},
        }
      );
      if (activeEventIdRef.current !== targetEventId) return;
      setAiProfile(res.data);
      setScanStats(res.data.stats || null);
      toast.success(`Refreshed: ${res.data.matchedCount} matching photos found!`);
    } catch (err) {
      if (activeEventIdRef.current !== targetEventId) return;
      const msg = err.response?.data?.error || 'Could not refresh matches';
      setScanError(msg);
      toast.error(msg);
    } finally {
      setScanning(false);
    }
  };

  const handleDeleteFaceData = async () => {
    if (!event?._id) return;
    if (
      !window.confirm(
        'Permanently delete your selfie photo, 128-D face descriptor, and matched gallery list for this event?'
      )
    ) {
      return;
    }
    try {
      await api.delete(`/events/${event._id}/face-match/me`);
      setAiProfile({ hasProfile: false, matchedPhotos: [] });
      setScanStats(null);
      setSelfieFile(null);
      setCapturedPreviewUrl('');
      setConsentChecked(false);
      setSelectedIds(new Set());
      toast.success('Your selfie and facial data have been permanently deleted');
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
    if (selectedIds.size === 0 || !event?._id) return;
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
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${event.slug}-my-photos.zip`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${selectedIds.size} photos`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'ZIP download failed');
    } finally {
      setDownloadingZip(false);
    }
  };

  const matchedPhotos = aiProfile?.matchedPhotos || [];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#FAF8F5] pb-24">
      {/* Header */}
      <section className="bg-[#141413] text-[#FAF8F5]">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#C9A24D]/45 bg-[#C9A24D]/15 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-widest text-[#E6CC8F]">
                <ScanFace className="h-3.5 w-3.5" />
                Private AI Face Scanner
              </div>
              <h1 className="mt-2.5 font-display text-3xl font-bold sm:text-4xl">
                Find Your Event Photos in Seconds
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-white/75">
                Scan your face using your phone or laptop camera. We compare your 128-D facial
                vector strictly against the selected event and show matching photos only to you.
              </p>
            </div>
            {event && (
              <Link
                to={`/e/${event.slug}${
                  qrKey
                    ? `?k=${qrKey}${matchedPhotos.length > 0 ? '&tab=ai' : ''}`
                    : matchedPhotos.length > 0
                    ? '?tab=ai'
                    : ''
                }`}
                className="inline-flex w-fit items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Event Gallery
              </Link>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl px-4 pt-8 sm:px-6 lg:px-8">
        {/* HTTPS / Secure Context Advisory */}
        {!isSecureOrigin && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">Mobile Wi-Fi Camera Notice (HTTPS vs HTTP)</p>
              <p className="mt-0.5 leading-relaxed">
                Android &amp; iOS browsers require <strong>HTTPS</strong> for in-browser live{' '}
                <code className="font-mono">getUserMedia</code> video previews over Wi-Fi IP addresses.
                You can still use the <strong>Take Selfie (Phone Camera)</strong> button below right now
                over HTTP, or run <code className="font-mono">npm --prefix frontend run dev:https</code>{' '}
                for live in-browser camera preview.
              </p>
            </div>
          </div>
        )}

        {/* Step 1: Select Event (if not locked to a route slug) */}
        <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div className="flex-1">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#6D6A64]">
                1. Selected Event Scope
              </label>
              <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                <select
                  value={selectedSlug}
                  onChange={(e) => handleEventSelect(e.target.value)}
                  className="flex-1 rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-2.5 text-sm font-medium outline-none focus:border-[#C9A24D]"
                >
                  <option value="">-- Choose a Live Event --</option>
                  {eventsList.map((ev) => (
                    <option key={ev._id} value={ev.slug}>
                      {ev.title} ({ev.photoCount} photos • {ev.location}
                      {ev.accessMode === 'pin_protected' ? ' • PIN' : ''})
                    </option>
                  ))}
                  {selectedSlug && !eventsList.some((e) => e.slug === selectedSlug) && (
                    <option value={selectedSlug}>{event?.title || selectedSlug}</option>
                  )}
                </select>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualSlugInput}
                    onChange={(e) => setManualSlugInput(e.target.value)}
                    placeholder="Or enter private event slug..."
                    className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-xs outline-none focus:border-[#C9A24D] sm:w-52"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (manualSlugInput.trim()) handleEventSelect(manualSlugInput.trim());
                    }}
                    className="rounded-xl bg-[#141413] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#2A2926]"
                  >
                    Load
                  </button>
                </div>
              </div>
            </div>

            {event && !requiresPin && (
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#6D6A64]">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {new Date(event.date).toLocaleDateString()}
                </span>
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-[#C9A24D]" />
                  {event.location}
                </span>
              </div>
            )}
          </div>

          {eventError && (
            <p className="mt-3 text-xs font-semibold text-red-600">{eventError}</p>
          )}
        </div>

        {/* Event PIN Gate */}
        {eventLoading ? (
          <div className="mt-8 flex justify-center py-12">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
          </div>
        ) : requiresPin && event ? (
          <form
            onSubmit={handlePinVerify}
            className="mx-auto mt-8 max-w-md rounded-3xl border border-[#141413]/10 bg-white p-8 text-center shadow-lg"
          >
            <Lock className="mx-auto h-10 w-10 text-[#C9A24D]" />
            <h2 className="mt-3 font-display text-2xl font-bold">{event.title}</h2>
            <p className="mt-1 text-xs text-[#6D6A64]">
              Enter the Event Access PIN before scanning your face in this private event.
            </p>
            <input
              type="text"
              required
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Event PIN"
              className="mt-4 w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-3 text-center font-mono text-lg tracking-widest"
            />
            <button
              type="submit"
              className="mt-4 w-full rounded-2xl bg-[#141413] py-3 text-sm font-bold text-white"
            >
              Unlock Event for Scanning
            </button>
          </form>
        ) : event && !event.allowFaceMatching ? (
          <div className="mt-8 rounded-3xl border border-[#141413]/10 bg-white p-10 text-center">
            <Lock className="mx-auto h-10 w-10 text-[#6D6A64]" />
            <h2 className="mt-3 font-display text-2xl font-bold">
              AI Face Matching Disabled by Studio
            </h2>
            <p className="mt-1 text-sm text-[#6D6A64]">
              The photographer has disabled AI face scanning for "{event.title}".
            </p>
          </div>
        ) : event ? (
          <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Left Column: Live Camera + Face-Position Guide + Capture/Retake + Consent */}
            <div className="space-y-5 lg:col-span-5">
              {!user ? (
                <div className="rounded-3xl border border-[#C9A24D]/35 bg-white p-6 shadow-sm">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A37F33]">
                    <ShieldCheck className="h-4 w-4" />
                    Private Guest Isolation
                  </div>
                  <h2 className="mt-2 font-display text-2xl font-bold">
                    Sign In to Unlock Your Private "My Photos" Vault
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#6D6A64]">
                    Your selfie and matched photographs are strictly tied to your account so no
                    other guest can ever view your face data or results.
                  </p>

                  <div className="mt-4 grid grid-cols-2 rounded-xl bg-stone p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setGuestOtpChallenge(null);
                        setGuestOtpError('');
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        authMode === 'register' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'
                      }`}
                    >
                      Quick Guest Pass
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setGuestOtpChallenge(null);
                        setGuestOtpError('');
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        authMode === 'login' ? 'bg-[#141413] text-white' : 'text-[#6D6A64]'
                      }`}
                    >
                      Existing Account
                    </button>
                  </div>

                  {guestOtpChallenge ? (
                    <div className="mt-4">
                      <OtpVerificationPanel
                        compact
                        challenge={guestOtpChallenge}
                        onVerify={handleInlineVerifyOtp}
                        onResend={handleInlineResendOtp}
                        onBack={() => {
                          setGuestOtpChallenge(null);
                          setGuestOtpError('');
                        }}
                        submitting={authBusy}
                        resending={guestResending}
                        errorMsg={guestOtpError}
                        submitLabel="Verify OTP & Unlock Vault"
                      />
                    </div>
                  ) : (
                    <form onSubmit={handleInlineAuth} className="mt-4 space-y-3">
                      {authMode === 'register' ? (
                        <>
                          <input
                            type="text"
                            value={guestName}
                            onChange={(e) => setGuestName(e.target.value)}
                            placeholder="Your Full Name (optional)"
                            className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setGuestChannel('email')}
                              className={`rounded-xl border py-2 text-[11px] font-bold ${
                                guestChannel === 'email'
                                  ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                                  : 'border-[#141413]/15 text-[#6D6A64]'
                              }`}
                            >
                              Email OTP
                            </button>
                            <button
                              type="button"
                              onClick={() => setGuestChannel('sms')}
                              className={`rounded-xl border py-2 text-[11px] font-bold ${
                                guestChannel === 'sms'
                                  ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                                  : 'border-[#141413]/15 text-[#6D6A64]'
                              }`}
                            >
                              Mobile SMS OTP
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExistingLoginMethod('email_otp')}
                            className={`rounded-xl border py-1.5 text-[11px] font-bold ${
                              existingLoginMethod === 'email_otp'
                                ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                                : 'border-[#141413]/15 text-[#6D6A64]'
                            }`}
                          >
                            Email OTP
                          </button>
                          <button
                            type="button"
                            onClick={() => setExistingLoginMethod('sms_otp')}
                            className={`rounded-xl border py-1.5 text-[11px] font-bold ${
                              existingLoginMethod === 'sms_otp'
                                ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                                : 'border-[#141413]/15 text-[#6D6A64]'
                            }`}
                          >
                            SMS OTP
                          </button>
                          <button
                            type="button"
                            onClick={() => setExistingLoginMethod('password')}
                            className={`rounded-xl border py-1.5 text-[11px] font-bold ${
                              existingLoginMethod === 'password'
                                ? 'border-[#141413] bg-[#141413] text-[#E6CC8F]'
                                : 'border-[#141413]/15 text-[#6D6A64]'
                            }`}
                          >
                            Password
                          </button>
                        </div>
                      )}

                      {((authMode === 'register' && guestChannel === 'email') ||
                        (authMode === 'login' && existingLoginMethod !== 'sms_otp')) && (
                        <input
                          type={
                            authMode === 'login' && existingLoginMethod === 'password'
                              ? 'text'
                              : 'email'
                          }
                          required
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                          placeholder={
                            authMode === 'login' && existingLoginMethod === 'password'
                              ? 'Email or Mobile (+91 / International)'
                              : 'Enter your email address'
                          }
                          className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                        />
                      )}

                      {((authMode === 'register' && guestChannel === 'sms') ||
                        (authMode === 'login' && existingLoginMethod === 'sms_otp')) && (
                        <PhoneCountryInput
                          compact
                          required
                          countryCode={guestCountryCode}
                          onCountryCodeChange={setGuestCountryCode}
                          value={guestPhone}
                          onChange={setGuestPhone}
                        />
                      )}

                      {authMode === 'login' && existingLoginMethod === 'password' && (
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={guestPassword}
                          onChange={(e) => setGuestPassword(e.target.value)}
                          placeholder="Password"
                          className="w-full rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-3.5 py-2.5 text-sm"
                        />
                      )}

                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full rounded-xl bg-[#141413] py-2.5 text-xs font-bold text-white hover:bg-[#2A2926]"
                      >
                        {authBusy
                          ? 'Please wait...'
                          : authMode === 'login' && existingLoginMethod === 'password'
                          ? 'Sign In'
                          : (authMode === 'register' ? guestChannel === 'email' : existingLoginMethod === 'email_otp')
                          ? 'Send Email OTP'
                          : 'Send Mobile SMS OTP'}
                      </button>
                    </form>
                  )}

                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleQuickDemoGuest}
                    className="mt-3 w-full rounded-xl border border-[#141413]/15 py-2 text-xs font-semibold text-[#141413] hover:bg-stone"
                  >
                    Use Demo Guest Account (guest@aurashot.in)
                  </button>
                </div>
              ) : (
                <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-xl font-bold text-[#141413]">
                      2. Capture Your Selfie
                    </h2>
                    {cameraActive && (
                      <button
                        type="button"
                        onClick={handleSwitchCamera}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 px-3 py-1.5 text-xs font-semibold hover:bg-stone"
                      >
                        <SwitchCamera className="h-3.5 w-3.5" />
                        Flip
                      </button>
                    )}
                  </div>

                  {/* Camera Viewport with Always-Mounted Video, Face Guide & Live Detection Overlay */}
                  <div className="relative mt-4 aspect-[3/4] w-full overflow-hidden rounded-2xl bg-[#141413] sm:aspect-[4/4]">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`h-full w-full object-cover ${
                        facingMode === 'user' ? 'scale-x-[-1]' : ''
                      } ${
                        cameraActive && !capturedPreviewUrl
                          ? 'opacity-100'
                          : 'pointer-events-none opacity-0'
                      }`}
                    />

                    {capturedPreviewUrl && (
                      <img
                        ref={previewImgRef}
                        src={capturedPreviewUrl}
                        alt="Captured selfie preview"
                        onLoad={detectFacesInPreviewImage}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    )}

                    {/* Real-Time Face Bounding-Box Canvas */}
                    <canvas
                      ref={overlayCanvasRef}
                      className={`pointer-events-none absolute inset-0 h-full w-full ${
                        cameraActive || capturedPreviewUrl ? 'opacity-100' : 'opacity-0'
                      }`}
                    />

                    {/* Initializing Camera Loading Overlay */}
                    {cameraStarting && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 p-6 text-center text-white backdrop-blur-sm">
                        <div className="h-11 w-11 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
                        <p className="mt-4 font-display text-lg font-bold text-[#E6CC8F]">
                          Initializing Camera...
                        </p>
                        <p className="mt-1 text-xs text-white/75">
                          Requesting stream and warming up face detector
                        </p>
                      </div>
                    )}

                    {/* Face-Position Guide Overlay */}
                    {cameraActive && !cameraStarting && !capturedPreviewUrl && (
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <div
                          className={`relative h-60 w-44 rounded-[50%] border-2 transition-colors duration-200 shadow-[0_0_0_9999px_rgba(12,12,11,0.45)] sm:h-64 sm:w-48 ${
                            cameraStatus === 'face_detected' ? 'border-emerald-400' : 'border-[#E6CC8F]'
                          }`}
                        >
                          <div
                            className={`animate-scan-line absolute inset-x-3 h-0.5 rounded-full bg-gradient-to-r from-transparent to-transparent ${
                              cameraStatus === 'face_detected' ? 'via-emerald-400' : 'via-[#E6CC8F]'
                            }`}
                          />
                        </div>
                        <span
                          className={`mt-4 rounded-full px-3.5 py-1 text-[11px] font-semibold backdrop-blur-sm ${
                            modelStatus === 'loading'
                              ? 'bg-black/80 text-[#E6CC8F]'
                              : modelStatus === 'error'
                              ? 'bg-red-900/90 text-red-100'
                              : (CAMERA_STATUS_UI[cameraStatus] || CAMERA_STATUS_UI.camera_ready)
                                  .badgeClass
                          }`}
                        >
                          {modelStatus === 'loading'
                            ? 'Camera ready • Loading face detection model...'
                            : modelStatus === 'error'
                            ? 'Face detection model failed to load'
                            : cameraStatus === 'face_detected'
                            ? `Face detected (${detectedConfidence}%${
                                detectedFacesCount > 1 ? ` • ${detectedFacesCount} faces` : ''
                              }) • Ready to capture`
                            : (CAMERA_STATUS_UI[cameraStatus] || CAMERA_STATUS_UI.camera_ready)
                                .label}
                        </span>
                      </div>
                    )}

                    {/* Idle / Error Placeholder State when Camera is Off */}
                    {!cameraActive && !cameraStarting && !capturedPreviewUrl && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white">
                        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#C9A24D]/20 text-[#E6CC8F]">
                          <ScanFace className="h-9 w-9" />
                        </div>
                        <p className="mt-4 font-display text-lg font-semibold">
                          Ready to Scan Your Face
                        </p>
                        <p className="mt-1 max-w-xs text-xs text-white/70">
                          {isSecureOrigin
                            ? 'Open your front camera with a guided frame, or upload an existing clear selfie.'
                            : 'Tap below to launch your phone camera directly over Wi-Fi, or upload a clear selfie.'}
                        </p>
                        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                          {isSecureOrigin ? (
                            <button
                              type="button"
                              onClick={() => startCamera()}
                              disabled={cameraStarting}
                              className="inline-flex items-center gap-2 rounded-2xl bg-[#C9A24D] px-5 py-3 text-xs font-bold text-[#141413] shadow-lg transition hover:bg-[#E6CC8F]"
                            >
                              <Camera className="h-4 w-4" />
                              {cameraStarting ? 'Starting Camera...' : 'Open Camera'}
                            </button>
                          ) : (
                            <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-[#C9A24D] px-5 py-3 text-xs font-bold text-[#141413] shadow-lg transition hover:bg-[#E6CC8F]">
                              <Camera className="h-4 w-4" />
                              Take Selfie (Phone Camera)
                              <input
                                type="file"
                                accept="image/*"
                                capture="user"
                                onChange={handleFileFallback}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Scanning Overlay */}
                    {scanning && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 p-6 text-center text-white backdrop-blur-sm">
                        <div className="h-12 w-12 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
                        <p className="mt-4 font-display text-lg font-bold text-[#E6CC8F]">
                          Scanning Event Photos...
                        </p>
                        <p className="mt-1 text-xs text-white/80">{SCAN_STEPS[scanStepIdx]}</p>
                      </div>
                    )}
                  </div>

                  {modelError && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                        <span>{modelError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={initBrowserFaceModel}
                        className="shrink-0 rounded-lg bg-[#141413] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        Retry Model
                      </button>
                    </div>
                  )}

                  {(cameraActive || capturedPreviewUrl) && modelStatus === 'ready' && (
                    <div
                      className={`mt-3 flex items-center gap-2 rounded-xl border p-3 text-xs font-medium ${
                        detectedFacesCount > 0
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : cameraStatus === 'no_face'
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-[#141413]/10 bg-[#FAF8F5] text-[#6D6A64]'
                      }`}
                    >
                      {detectedFacesCount > 0 ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          <span>
                            {detectedFacesCount === 1
                              ? `Face detected (${detectedConfidence}% confidence) — ready to ${
                                  capturedPreviewUrl ? 'scan event photos' : 'capture selfie'
                                }.`
                              : `${detectedFacesCount} faces detected — ready to ${
                                  capturedPreviewUrl ? 'scan event photos' : 'capture selfie'
                                } (primary centered face will be matched).`}
                          </span>
                        </>
                      ) : (
                        <>
                          <ScanFace className="h-4 w-4 shrink-0 text-[#C9A24D]" />
                          <span>
                            {capturedPreviewUrl
                              ? 'Face not detected in preview — server AI will still verify on scan, or try Retake.'
                              : cameraStatus === 'no_face'
                              ? 'Face not detected — center your face in even front lighting to enable Capture Selfie.'
                              : 'Camera ready — initializing live face detection...'}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {selfieNotice && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>{selfieNotice}</span>
                    </div>
                  )}

                  {cameraError && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        <strong>Camera error:</strong> {cameraError}
                      </span>
                    </div>
                  )}

                  {/* Capture / Retake / Upload Fallback Controls */}
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {cameraActive && !capturedPreviewUrl && (
                      <button
                        type="button"
                        onClick={handleCaptureSelfie}
                        disabled={modelStatus !== 'ready' || detectedFacesCount < 1}
                        title={
                          detectedFacesCount < 1
                            ? 'Center your face until "Face detected" appears'
                            : 'Capture selfie frame'
                        }
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#141413] px-4 py-3 text-xs font-bold text-white transition hover:bg-[#2A2926] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Camera className="h-4 w-4 text-[#C9A24D]" />
                        {detectedFacesCount >= 1 ? 'Capture Selfie' : 'Waiting for Face...'}
                      </button>
                    )}

                    {capturedPreviewUrl && (
                      <button
                        type="button"
                        onClick={handleRetake}
                        disabled={scanning}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#141413]/20 bg-white px-4 py-3 text-xs font-bold text-[#141413] transition hover:bg-stone"
                      >
                        <RotateCcw className="h-4 w-4" />
                        Retake
                      </button>
                    )}

                    <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-3 text-xs font-semibold text-[#141413] transition hover:bg-stone">
                      <Camera className="h-4 w-4 text-[#C9A24D]" />
                      Phone Camera
                      <input
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={handleFileFallback}
                        className="hidden"
                      />
                    </label>

                    <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#141413]/15 bg-[#FAF8F5] px-4 py-3 text-xs font-semibold text-[#141413] transition hover:bg-stone">
                      <Upload className="h-4 w-4 text-[#C9A24D]" />
                      Upload Photo
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleFileFallback}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {/* Consent & Submit Form */}
                  <form onSubmit={handleScanSelfie} className="mt-5 space-y-4 border-t border-[#141413]/10 pt-4">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#141413]/10 bg-[#FAF8F5] p-3.5 text-xs leading-relaxed text-[#141413]">
                      <input
                        type="checkbox"
                        checked={consentChecked}
                        onChange={(e) => setConsentChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded accent-[#C9A24D]"
                      />
                      <span>
                        <strong>Biometric Consent:</strong> I consent to extracting my facial
                        embedding solely to find matching photographs inside{' '}
                        <strong>{event.title}</strong>. My selfie and vector are private to me and
                        can be deleted anytime.
                      </span>
                    </label>

                    {scanError && (
                      <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-700">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{scanError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={scanning || !selfieFile || !consentChecked}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#C9A24D] py-3.5 text-sm font-bold text-[#141413] shadow-md transition hover:bg-[#E6CC8F] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4" />
                      {scanning ? 'Scanning & Matching Faces...' : 'Scan & Find My Photos'}
                    </button>
                  </form>
                </div>
              )}
            </div>

            {/* Right Column: Private "My Photos" Gallery & Privacy Controls */}
            <div ref={resultsRef} className="space-y-6 lg:col-span-7">
              {/* Privacy & Profile Status Bar */}
              {user && (
                <div className="rounded-3xl border border-[#141413]/10 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div className="flex items-center gap-3.5">
                      {aiProfile?.selfieUrl ? (
                        <img
                          src={resolveMediaUrl(aiProfile.selfieUrl)}
                          alt="Your stored scan selfie"
                          className="h-12 w-12 rounded-2xl border border-[#C9A24D] object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                          <ShieldCheck className="h-6 w-6" />
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-display text-lg font-bold text-[#141413]">
                            Private "My Photos" Gallery
                          </h3>
                          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                            Visible Only to {user.name}
                          </span>
                        </div>
                        <p className="text-xs text-[#6D6A64]">
                          {aiProfile?.hasProfile
                            ? `Consent recorded ${new Date(
                                aiProfile.consentGivenAt
                              ).toLocaleString()} • ${matchedPhotos.length} matched photos`
                            : 'No biometric profile stored yet for this event'}
                        </p>
                      </div>
                    </div>

                    {aiProfile?.hasProfile && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleRematch}
                          disabled={scanning}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#2A2926] disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
                          Scan New Photos
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteFaceData}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Face Data
                        </button>
                      </div>
                    )}
                  </div>

                  {scanStats && (
                    <div className="mt-4 flex flex-wrap gap-3 border-t border-[#141413]/10 pt-3 text-[11px] text-[#6D6A64]">
                      <span>
                        Event photos checked: <strong className="text-[#141413]">{scanStats.indexedPhotosCount}</strong> / {scanStats.totalEventPhotos}
                      </span>
                      <span>
                        Faces indexed in event: <strong className="text-[#141413]">{scanStats.facesDetectedInEvent}</strong>
                      </span>
                      <span>
                        Matches found: <strong className="text-[#141413]">{matchedPhotos.length}</strong>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Matched Photos Grid / Empty / No-Match States */}
              {profileLoading ? (
                <div className="flex h-64 items-center justify-center rounded-3xl border border-[#141413]/10 bg-white">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#C9A24D] border-t-transparent" />
                </div>
              ) : !user ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-3xl border border-dashed border-[#141413]/15 bg-white p-8 text-center">
                  <Lock className="h-9 w-9 text-[#C9A24D]" />
                  <p className="mt-3 font-display text-xl font-semibold">
                    Sign in on the left to start your private AI face scan
                  </p>
                </div>
              ) : !aiProfile?.hasProfile ? (
                <div className="flex min-h-[340px] flex-col items-center justify-center rounded-3xl border border-dashed border-[#141413]/15 bg-white p-8 text-center">
                  <Sparkles className="h-10 w-10 text-[#C9A24D]" />
                  <h3 className="mt-3 font-display text-2xl font-bold">
                    Your Personal Photos Will Appear Here
                  </h3>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-[#6D6A64]">
                    Capture a selfie with the guided camera on the left, confirm consent, and click
                    "Scan &amp; Find My Photos" to discover every photograph of you in{' '}
                    <strong>{event.title}</strong>.
                  </p>
                </div>
              ) : matchedPhotos.length === 0 ? (
                <div className="flex min-h-[320px] flex-col items-center justify-center rounded-3xl border border-amber-200 bg-white p-8 text-center">
                  <AlertCircle className="h-10 w-10 text-amber-500" />
                  <h3 className="mt-3 font-display text-2xl font-bold">
                    {scanStats?.totalEventPhotos === 0
                      ? 'No Photos Uploaded to Event Yet'
                      : 'No Matching Photos Found Yet'}
                  </h3>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-[#6D6A64]">
                    {scanStats?.totalEventPhotos === 0 ? (
                      <>
                        <strong>{event.title}</strong> currently has 0 uploaded event photos. Your
                        selfie profile is saved privately — once the photographer uploads wedding
                        photographs, click <strong>Scan New Photos</strong>.
                      </>
                    ) : (
                      <>
                        We scanned the indexed photos in <strong>{event.title}</strong> and
                        didn&apos;t find a confident match for this selfie. Try retaking in
                        brighter, even front lighting, or click <strong>Scan New Photos</strong>{' '}
                        later as live DSLR shots arrive.
                      </>
                    )}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleRetake}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#141413] px-4 py-2 text-xs font-semibold text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retake Selfie
                    </button>
                    <button
                      type="button"
                      onClick={handleRematch}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#141413]/15 px-4 py-2 text-xs font-semibold text-[#141413]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Scan New Photos
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      {matchedPhotos.length} verified photo{matchedPhotos.length > 1 ? 's' : ''}{' '}
                      matched in {event.title}
                    </div>
                    {selectedIds.size > 0 && event.allowGuestDownloads && (
                      <button
                        type="button"
                        onClick={handleDownloadZip}
                        disabled={downloadingZip}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#C9A24D] px-4 py-2 text-xs font-bold text-[#141413] hover:bg-[#E6CC8F]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {downloadingZip
                          ? 'Preparing ZIP...'
                          : `Download Selected (${selectedIds.size})`}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                    {matchedPhotos.map((photo, idx) => {
                      const isSelected = selectedIds.has(photo._id);
                      return (
                        <div
                          key={photo._id}
                          className={`group relative aspect-[4/5] overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                            isSelected
                              ? 'border-[#C9A24D] ring-2 ring-[#C9A24D]'
                              : 'border-[#141413]/10'
                          }`}
                        >
                          <img
                            src={resolveMediaUrl(photo.thumbUrl)}
                            alt={photo.originalName}
                            onClick={() => setLightboxIndex(idx)}
                            className="h-full w-full cursor-pointer object-cover transition duration-500 group-hover:scale-105"
                          />
                          {photo.similarity != null && (
                            <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-[#C9A24D] px-2.5 py-0.5 text-[10px] font-bold text-[#141413] shadow-sm">
                              {photo.similarity}% match
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleSelect(photo._id)}
                            className="absolute right-2.5 top-2.5 rounded-lg bg-black/60 p-1.5 text-white backdrop-blur-sm hover:bg-black/85"
                            aria-label="Select photo"
                          >
                            {isSelected ? (
                              <CheckSquare className="h-4 w-4 text-[#E6CC8F]" />
                            ) : (
                              <Square className="h-4 w-4" />
                            )}
                          </button>

                          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2.5">
                            <button
                              type="button"
                              onClick={() => setLightboxIndex(idx)}
                              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur-sm hover:bg-white/25"
                            >
                              <Eye className="h-3 w-3" />
                              Preview
                            </button>
                            <div className="flex items-center gap-1.5">
                              {event.allowGuestDownloads && (
                                <a
                                  href={resolveMediaUrl(photo.downloadUrl)}
                                  download={photo.originalName}
                                  className="rounded-lg bg-white/90 p-1.5 text-[#141413] hover:bg-[#E6CC8F]"
                                  title="Download"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {lightboxIndex !== null && (
        <PhotoLightbox
          photos={matchedPhotos}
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

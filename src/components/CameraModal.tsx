import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, X } from 'lucide-react';

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
  onFallbackFilePick: () => void;
}

export function CameraModal({
  isOpen,
  onClose,
  onCapture,
  onFallbackFilePick,
}: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    async function startCamera() {
      setError(null);
      setIsReady(false);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Live camera preview is not supported in this browser. Use Photo Upload instead.');
        return;
      }

      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setIsReady(true);
        }
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Camera access was denied. Allow camera permission in your browser settings or upload a photo.'
            : 'Unable to open live camera on this device. You can still take or pick a photo directly.';
        setError(msg);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !isReady) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    onCapture(dataUrl);
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Receipt camera viewfinder"
    >
      <div className="camera-modal">
        <div className="camera-header">
          <div>
            <h2>Align Receipt</h2>
            <p>Keep the total and items flat inside the frame</p>
          </div>
          <button
            id="camera-close-btn"
            type="button"
            className="icon-btn icon-btn-dark"
            onClick={onClose}
            aria-label="Close camera"
          >
            <X size={20} />
          </button>
        </div>

        <div className="camera-stage">
          {error ? (
            <div className="camera-error">
              <Camera size={32} strokeWidth={1.6} />
              <p>{error}</p>
              <button
                id="camera-fallback-upload-btn"
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onFallbackFilePick();
                }}
              >
                <Upload size={16} />
                Choose or Take Photo
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                className="camera-video"
                playsInline
                muted
                autoPlay
              />
              <div className="camera-guide" aria-hidden="true">
                <span className="corner corner-tl" />
                <span className="corner corner-tr" />
                <span className="corner corner-bl" />
                <span className="corner corner-br" />
              </div>
              {!isReady && <div className="camera-loading">Starting camera…</div>}
            </>
          )}
        </div>

        {!error && (
          <div className="camera-controls">
            <button
              id="camera-flip-btn"
              type="button"
              className="btn-camera-secondary"
              onClick={() =>
                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
              }
              title="Switch camera"
            >
              <RefreshCw size={18} />
              <span>Flip</span>
            </button>

            <button
              id="camera-shutter-btn"
              type="button"
              className="shutter-btn"
              onClick={handleSnap}
              disabled={!isReady}
              aria-label="Capture receipt photo"
            >
              <span className="shutter-inner" />
            </button>

            <button
              id="camera-pick-instead-btn"
              type="button"
              className="btn-camera-secondary"
              onClick={() => {
                onClose();
                onFallbackFilePick();
              }}
            >
              <Upload size={18} />
              <span>Upload</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

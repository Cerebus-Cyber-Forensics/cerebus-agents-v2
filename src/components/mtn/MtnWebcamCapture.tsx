import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload } from 'lucide-react';

interface MtnWebcamCaptureProps {
  docLabel: string;
  onCapture: (dataUrl: string, fileName: string) => void;
  onFallbackUpload: () => void;
}

export function MtnWebcamCapture({
  docLabel,
  onCapture,
  onFallbackUpload,
}: MtnWebcamCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState('');

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraState('starting');
      setErrorMessage('');

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState('error');
        setErrorMessage('Camera access is not supported in this browser.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraState('ready');
      } catch (err) {
        setCameraState('error');
        setErrorMessage(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was declined. Allow camera access or upload a JPEG file instead.'
            : 'No camera detected on this device. You can upload a JPEG photo instead.',
        );
      }
    },
    [stopStream],
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || cameraState !== 'ready') return;

    const canvas = document.createElement('canvas');
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const fileName = `captured-${docLabel.toLowerCase().replace(/\s+/g, '-')}-${stamp}.jpg`;

    stopStream();
    onCapture(dataUrl, fileName);
  };

  return (
    <div className="space-y-4">
      <div className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 aspect-[4/3] flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover ${cameraState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
        />

        {/* Alignment framing reticle when camera is active */}
        {cameraState === 'ready' && (
          <div className="pointer-events-none absolute inset-6 border-2 border-[#FFCB05]/80 rounded-lg">
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/70 text-white text-xs px-3 py-1 rounded">
              Align {docLabel} inside frame
            </div>
          </div>
        )}

        {cameraState === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 gap-2 p-6 text-center">
            <Camera className="w-8 h-8" />
            <p className="text-sm">Starting camera…</p>
          </div>
        )}

        {cameraState === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50 text-slate-700 gap-3 p-6 text-center">
            <Camera className="w-8 h-8 text-slate-400" />
            <p className="text-sm font-medium max-w-sm">{errorMessage}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-1">
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold border border-slate-300 bg-white hover:bg-slate-50 rounded-full text-[#1A1A1A] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry camera
              </button>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onFallbackUpload();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#FFCB05] hover:bg-[#F5B700] rounded-full text-[#1A1A1A] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload file instead
              </button>
            </div>
          </div>
        )}
      </div>

      {cameraState === 'ready' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border border-slate-300 rounded-full text-[#1A1A1A] hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Switch camera
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stopStream();
                onFallbackUpload();
              }}
              className="px-4 py-2.5 text-sm font-semibold text-slate-600 hover:text-[#1A1A1A] transition-colors cursor-pointer"
            >
              Upload file instead
            </button>
            <button
              type="button"
              onClick={handleCapture}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold bg-[#FFCB05] hover:bg-[#F5B700] text-[#1A1A1A] rounded-full transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Capture photo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

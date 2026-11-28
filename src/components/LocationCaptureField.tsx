import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import {
  buildExternalMapUrl,
  CapturedLocation,
  captureCurrentLocation,
  formatCoordinates,
  formatLocationTimestamp,
  getLocationPermissionState,
  hasValidCoordinates,
} from '../utils/locationUtils';

interface LocationCaptureFieldProps {
  location: CapturedLocation | null;
  onChange: (next: CapturedLocation | null) => void;
  autoCaptureIfPermitted?: boolean;
  label?: string;
  helperText?: string;
  disabled?: boolean;
}

export function LocationCaptureField({
  location,
  onChange,
  autoCaptureIfPermitted = false,
  label = 'Current Location (GPS)',
  helperText = 'Captures device coordinates at submission for territory verification.',
  disabled = false,
}: LocationCaptureFieldProps) {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState('');

  const handleCapture = async () => {
    if (disabled || capturing) return;
    setCapturing(true);
    setError('');
    try {
      const captured = await captureCurrentLocation();
      onChange(captured);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to capture current location.',
      );
    } finally {
      setCapturing(false);
    }
  };

  useEffect(() => {
    if (!autoCaptureIfPermitted || disabled || location) return;
    let active = true;
    void getLocationPermissionState().then((state) => {
      if (!active || state !== 'granted') return;
      setCapturing(true);
      void captureCurrentLocation()
        .then((captured) => {
          if (!active) return;
          onChange(captured);
        })
        .catch(() => {
          // Non-fatal on silent auto-capture
        })
        .finally(() => {
          if (active) setCapturing(false);
        });
    });
    return () => {
      active = false;
    };
  }, [autoCaptureIfPermitted, disabled, location, onChange]);

  const isCaptured =
    location !== null &&
    hasValidCoordinates(location.latitude, location.longitude);

  return (
    <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 text-[#0812B8]">
            <MapPin className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900">{label}</p>
            <p className="text-xs text-slate-500">{helperText}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isCaptured && (
            <a
              href={buildExternalMapUrl(location.latitude, location.longitude)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>View Map</span>
            </a>
          )}
          <button
            type="button"
            disabled={disabled || capturing}
            onClick={handleCapture}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
              isCaptured
                ? 'text-slate-700 bg-white border border-slate-200 hover:bg-slate-50'
                : 'text-white bg-[#0812B8] hover:bg-[#060E94]'
            }`}
          >
            {capturing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isCaptured ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <MapPin className="w-3.5 h-3.5" />
            )}
            <span>
              {capturing
                ? 'Capturing...'
                : isCaptured
                  ? 'Refresh Location'
                  : 'Capture Current Location'}
            </span>
          </button>
        </div>
      </div>

      {isCaptured && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 pt-2 border-t border-slate-200">
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {formatCoordinates(location.latitude, location.longitude)}
          </span>
          {typeof location.accuracyMeters === 'number' && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums">
                ±{location.accuracyMeters}m accuracy
              </span>
            </>
          )}
          {location.capturedAt && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="font-mono tabular-nums">
                Captured {formatLocationTimestamp(location.capturedAt)}
              </span>
            </>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
        >
          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

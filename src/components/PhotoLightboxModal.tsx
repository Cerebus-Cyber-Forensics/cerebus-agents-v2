import {
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Download,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { fetchDocumentById } from '../services/ledgerService';

export interface ExpandedPhotoTarget {
  title: string;
  subtitle?: string;
  docId?: string;
  inlineUrl?: string;
  fallbackThumbUrl?: string;
  fileName?: string;
}

interface PhotoLightboxModalProps {
  target: ExpandedPhotoTarget | null;
  onClose: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

export function PhotoLightboxModal({
  target,
  onClose,
}: PhotoLightboxModalProps) {
  const [fullUrl, setFullUrl] = useState<string>('');
  const [resolvedFileName, setResolvedFileName] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const [zoomFactor, setZoomFactor] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [natSize, setNatSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 900, height: 640 });
  const [isDragging, setIsDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });

  useEffect(() => {
    setZoomFactor(1);
    setRotation(0);
    setNatSize(null);
    setIsDragging(false);

    if (!target) {
      setFullUrl('');
      setResolvedFileName('');
      setLoading(false);
      return;
    }

    if (target.inlineUrl) {
      setFullUrl(target.inlineUrl);
      setResolvedFileName(target.fileName || 'agent-photo.jpg');
      setLoading(false);
      return;
    }

    if (!target.docId) {
      setFullUrl(target.fallbackThumbUrl || '');
      setResolvedFileName(target.fileName || 'agent-photo.jpg');
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setFullUrl(target.fallbackThumbUrl || '');
    setResolvedFileName(target.fileName || 'agent-photo.jpg');

    fetchDocumentById(target.docId)
      .then((docData) => {
        if (!active) return;
        if (docData?.dataUrl) {
          setFullUrl(docData.dataUrl);
          if (docData.fileName) {
            setResolvedFileName(docData.fileName);
          }
        }
      })
      .catch(() => {
        // Keep fallbackThumbUrl visible if full-resolution fetch fails
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [target]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [target]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoomFactor((prev) => clampZoom(prev + delta));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [target]);

  const handleZoomIn = useCallback(() => {
    setZoomFactor((prev) => clampZoom(prev + ZOOM_STEP));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoomFactor((prev) => clampZoom(prev - ZOOM_STEP));
  }, []);

  const handleReset = useCallback(() => {
    setZoomFactor(1);
    setRotation(0);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleReset();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setRotation((prev) => (prev + 90) % 360);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose, handleZoomIn, handleZoomOut, handleReset]);

  if (!target) return null;

  const displaySrc = fullUrl || target.fallbackThumbUrl || '';
  const isSideways = rotation % 180 !== 0;
  const effNatW = natSize ? (isSideways ? natSize.height : natSize.width) : 0;
  const effNatH = natSize ? (isSideways ? natSize.width : natSize.height) : 0;

  const baseFitScale =
    effNatW > 0 && effNatH > 0
      ? Math.min(
          Math.max(160, viewportSize.width - 48) / effNatW,
          Math.max(160, viewportSize.height - 48) / effNatH,
          2.5,
        )
      : 1;

  const displayScale = baseFitScale * zoomFactor;
  const boxWidth = effNatW > 0 ? Math.round(effNatW * displayScale) : undefined;
  const boxHeight = effNatH > 0 ? Math.round(effNatH * displayScale) : undefined;
  const imgWidth = natSize ? Math.round(natSize.width * displayScale) : undefined;
  const imgHeight = natSize
    ? Math.round(natSize.height * displayScale)
    : undefined;

  const canPan =
    (boxWidth !== undefined && boxWidth > viewportSize.width - 24) ||
    (boxHeight !== undefined && boxHeight > viewportSize.height - 24) ||
    zoomFactor > 1;

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!canPan || e.button !== 0 || !viewportRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !viewportRef.current) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      dragStateRef.current.moved = true;
    }
    viewportRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = dragStateRef.current.scrollTop - dy;
  };

  const stopDragging = () => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      setIsDragging(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${target.title} full picture`}
      onClick={() => {
        if (!dragStateRef.current.moved) {
          onClose();
        }
        dragStateRef.current.moved = false;
      }}
      className="fixed inset-0 z-[70] bg-slate-950/90 backdrop-blur-xs flex flex-col"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white shrink-0">
            <Maximize2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white truncate">
              {target.title}
            </h3>
            {(target.subtitle || resolvedFileName) && (
              <p className="text-xs text-slate-300 truncate">
                {target.subtitle || resolvedFileName}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          {displaySrc && (
            <div className="flex items-center gap-1 mr-1 bg-white/10 rounded-lg p-1">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomFactor <= MIN_ZOOM}
                title="Zoom out (-)"
                aria-label="Zoom out"
                className="p-1.5 text-slate-200 hover:text-white hover:bg-white/15 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="min-w-[46px] text-center font-mono tabular-nums text-xs font-medium text-white px-1">
                {Math.round(zoomFactor * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomFactor >= MAX_ZOOM}
                title="Zoom in (+)"
                aria-label="Zoom in"
                className="p-1.5 text-slate-200 hover:text-white hover:bg-white/15 disabled:opacity-40 rounded-md transition-colors cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((prev) => (prev + 90) % 360)}
                title="Rotate 90° (R)"
                aria-label="Rotate photo"
                className="p-1.5 text-slate-200 hover:text-white hover:bg-white/15 rounded-md transition-colors cursor-pointer"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              {(zoomFactor !== 1 || rotation !== 0) && (
                <button
                  type="button"
                  onClick={handleReset}
                  title="Reset view (0)"
                  aria-label="Reset zoom and rotation"
                  className="p-1.5 text-slate-200 hover:text-white hover:bg-white/15 rounded-md transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {loading && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-200 bg-white/10 rounded-md">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="hidden sm:inline">Loading full image...</span>
            </span>
          )}
          {displaySrc && (
            <a
              href={displaySrc}
              download={resolvedFileName || 'agent-photo.jpg'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-white/10 hover:bg-white/20 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close expanded picture"
            className="p-2 text-slate-200 hover:text-white hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDragging}
        onMouseLeave={stopDragging}
        className={`flex-1 min-h-0 overflow-auto flex p-4 sm:p-8 select-none ${
          canPan ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
      >
        {displaySrc ? (
          <div
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setZoomFactor((prev) => (prev > 1.05 ? 1 : 2.25));
            }}
            className="m-auto shrink-0 relative rounded-xl shadow-2xl bg-slate-900 border border-white/15 overflow-hidden"
            style={
              boxWidth && boxHeight
                ? { width: boxWidth, height: boxHeight }
                : undefined
            }
          >
            <img
              src={displaySrc}
              alt={target.title}
              draggable={false}
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setNatSize({
                    width: img.naturalWidth,
                    height: img.naturalHeight,
                  });
                }
              }}
              style={
                imgWidth && imgHeight
                  ? {
                      width: imgWidth,
                      height: imgHeight,
                      position: 'absolute',
                      top: '50%',
                      left: '50%',
                      transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                    }
                  : undefined
              }
              className={
                imgWidth && imgHeight
                  ? 'block'
                  : 'max-w-full max-h-[85vh] w-auto h-auto object-contain block'
              }
            />
          </div>
        ) : loading ? (
          <div className="m-auto flex flex-col items-center gap-3 text-slate-200">
            <Loader2 className="w-7 h-7 animate-spin" />
            <span className="text-xs">Loading full-size picture...</span>
          </div>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="m-auto bg-slate-900 border border-white/15 rounded-xl px-6 py-4 text-sm text-slate-200"
          >
            Full-size picture is unavailable.
          </div>
        )}
      </div>
    </div>
  );
}

import {
  MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Download,
  FileText,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { fetchDocumentById } from '../services/ledgerService';
import { AgentDocument } from '../types';
import { formatTimestamp } from '../utils/cycleUtils';
import { formatBytes } from '../utils/fileUtils';
import { CerebusLoader } from './CerebusLoader';

interface DocumentPreviewModalProps {
  docId: string | null;
  docTitle?: string;
  onClose: () => void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;
const QUICK_ZOOM_LEVELS = [1, 1.5, 2, 3] as const;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
}

function dataUrlToBlobUrl(dataUrl: string): string | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mimeType = mimeMatch ? mimeMatch[1] : 'application/pdf';

    if (header.includes(';base64')) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    }

    const decoded = decodeURIComponent(payload);
    return URL.createObjectURL(new Blob([decoded], { type: mimeType }));
  } catch {
    return null;
  }
}

export function DocumentPreviewModal({
  docId,
  docTitle,
  onClose,
}: DocumentPreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [docData, setDocData] = useState<AgentDocument | null>(null);
  const [error, setError] = useState('');

  const [zoomFactor, setZoomFactor] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [natSize, setNatSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [viewportSize, setViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 820, height: 540 });
  const [isDragging, setIsDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({
    active: false,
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

    if (!docId) {
      setDocData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    fetchDocumentById(docId)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setError('Document record could not be found.');
        } else {
          setDocData(res);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load document.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [docId]);

  const isPdf = docData?.mimeType === 'application/pdf';
  const isImage =
    docData?.mimeType.startsWith('image/') ||
    docData?.dataUrl.startsWith('data:image/');

  const pdfBlobUrl = useMemo(() => {
    if (!isPdf || !docData?.dataUrl) return null;
    return dataUrlToBlobUrl(docData.dataUrl);
  }, [isPdf, docData?.dataUrl]);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) {
        URL.revokeObjectURL(pdfBlobUrl);
      }
    };
  }, [pdfBlobUrl]);

  // Track viewport size so "Fit (100%)" adapts cleanly when resizing or toggling fullscreen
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
  }, [docId, isExpanded, loading]);

  // Support pinch-to-zoom / Ctrl+Wheel on the document viewport
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !isImage) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.15 : -0.15;
      setZoomFactor((prev) => clampZoom(prev + delta));
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [isImage, docData]);

  const handleResetView = useCallback(() => {
    setZoomFactor(1);
    setRotation(0);
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoomFactor((prev) => clampZoom(prev + ZOOM_STEP));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoomFactor((prev) => clampZoom(prev - ZOOM_STEP));
  }, []);

  const handleRotate = useCallback(() => {
    setRotation((prev) => (prev + 90) % 360);
  }, []);

  // Keyboard shortcuts while modal is open
  useEffect(() => {
    if (!docId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (!docData) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleResetView();
      } else if (e.key.toLowerCase() === 'r' && isImage) {
        e.preventDefault();
        handleRotate();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsExpanded((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    docId,
    docData,
    isImage,
    onClose,
    handleZoomIn,
    handleZoomOut,
    handleResetView,
    handleRotate,
  ]);

  if (!docId) return null;

  const isSideways = rotation % 180 !== 0;
  const effNatW = natSize ? (isSideways ? natSize.height : natSize.width) : 0;
  const effNatH = natSize ? (isSideways ? natSize.width : natSize.height) : 0;

  const baseFitScale =
    effNatW > 0 && effNatH > 0
      ? Math.min(
          Math.max(120, viewportSize.width - 40) / effNatW,
          Math.max(120, viewportSize.height - 40) / effNatH,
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
    isImage &&
    ((boxWidth !== undefined && boxWidth > viewportSize.width - 24) ||
      (boxHeight !== undefined && boxHeight > viewportSize.height - 24) ||
      zoomFactor > 1);

  const handleMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!canPan || e.button !== 0 || !viewportRef.current) return;
    e.preventDefault();
    dragStateRef.current = {
      active: true,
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
    viewportRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = dragStateRef.current.scrollTop - dy;
  };

  const stopDragging = () => {
    if (dragStateRef.current.active) {
      dragStateRef.current.active = false;
      setIsDragging(false);
    }
  };

  const handleDoubleClickImage = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isImage) return;
    const vp = viewportRef.current;
    if (!vp) return;

    if (zoomFactor > 1.05) {
      setZoomFactor(1);
      return;
    }

    const rect = vp.getBoundingClientRect();
    const clickX = e.clientX - rect.left + vp.scrollLeft;
    const clickY = e.clientY - rect.top + vp.scrollTop;
    const targetZoom = 2.25;
    const ratio = targetZoom / zoomFactor;

    setZoomFactor(targetZoom);
    requestAnimationFrame(() => {
      if (!viewportRef.current) return;
      viewportRef.current.scrollTo({
        left: Math.max(0, clickX * ratio - rect.width / 2),
        top: Math.max(0, clickY * ratio - rect.height / 2),
        behavior: 'smooth',
      });
    });
  };

  const zoomPercent = Math.round(zoomFactor * 100);
  const pdfSrc = pdfBlobUrl
    ? `${pdfBlobUrl}#zoom=${zoomPercent}`
    : docData?.dataUrl || '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div
        className={`bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden transition-all ${
          isExpanded
            ? 'w-[96vw] max-w-[96vw] h-[94vh] max-h-[94vh]'
            : 'w-full max-w-4xl h-[88vh] max-h-[90vh]'
        }`}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {docData?.fileName || docTitle || 'Document Preview'}
            </h3>
            {docData && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                <span>{docData.docCategory.replace('_', ' ')}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatBytes(docData.fileSize)}
                </span>
                <span aria-hidden="true">·</span>
                <span>Uploaded by {docData.uploadedByName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatTimestamp(docData.uploadedAt)}
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              title={isExpanded ? 'Exit fullscreen (F)' : 'Expand viewer (F)'}
              aria-label={isExpanded ? 'Exit fullscreen' : 'Expand viewer'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              {isExpanded ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isExpanded ? 'Normal' : 'Fullscreen'}
              </span>
            </button>
            {docData && (
              <a
                href={docData.dataUrl}
                download={docData.fileName}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Zoom & Inspection Toolbar */}
        {!loading && docData && (isImage || isPdf) && (
          <div className="px-4 sm:px-6 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoomFactor <= MIN_ZOOM}
                title="Zoom out (-)"
                aria-label="Zoom out"
                className="inline-flex items-center justify-center w-8 h-8 text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <span
                className="min-w-[54px] text-center font-mono tabular-nums text-xs font-semibold text-slate-800 px-2 py-1 bg-white border border-slate-200 rounded-md"
                aria-live="polite"
              >
                {zoomPercent}%
              </span>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoomFactor >= MAX_ZOOM}
                title="Zoom in (+)"
                aria-label="Zoom in"
                className="inline-flex items-center justify-center w-8 h-8 text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              <div className="hidden sm:flex items-center gap-1 pl-2 ml-1 border-l border-slate-200">
                {QUICK_ZOOM_LEVELS.map((level) => {
                  const isActive = Math.abs(zoomFactor - level) < 0.01;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setZoomFactor(level)}
                      className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {level === 1 ? 'Fit' : `${Math.round(level * 100)}%`}
                    </button>
                  );
                })}
              </div>

              {isImage && (
                <button
                  type="button"
                  onClick={handleRotate}
                  title="Rotate 90° (R)"
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer ml-1"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Rotate</span>
                </button>
              )}

              {(zoomFactor !== 1 || rotation !== 0) && (
                <button
                  type="button"
                  onClick={handleResetView}
                  title="Reset view (0)"
                  className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 hidden md:block">
              {isImage
                ? canPan
                  ? 'Drag to pan · Double-click to reset · Ctrl+Scroll to zoom'
                  : 'Double-click image to zoom 225% · Ctrl+Scroll to zoom'
                : 'Use zoom presets above or PDF controls · Press F for fullscreen'}
            </p>
          </div>
        )}

        {/* Document Canvas */}
        <div
          ref={viewportRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDragging}
          onMouseLeave={stopDragging}
          className={`flex-1 overflow-auto bg-slate-100 flex relative select-none ${
            isPdf ? 'p-3 sm:p-4' : 'p-4 sm:p-6'
          } ${canPan ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
        >
          {loading && (
            <div className="m-auto">
              <CerebusLoader
                compact
                label="Retrieving compliance document..."
              />
            </div>
          )}
          {!loading && error && (
            <div className="m-auto text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
              {error}
            </div>
          )}
          {!loading && docData && isImage && (
            <div
              onDoubleClick={handleDoubleClickImage}
              className="m-auto shrink-0 relative bg-white border border-slate-200 rounded-lg shadow-xs overflow-hidden"
              style={
                boxWidth && boxHeight
                  ? { width: boxWidth, height: boxHeight }
                  : undefined
              }
            >
              <img
                src={docData.dataUrl}
                alt={docData.fileName}
                referrerPolicy="no-referrer"
                draggable={false}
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
                    : 'max-w-full max-h-[68vh] object-contain block'
                }
              />
            </div>
          )}
          {!loading && docData && isPdf && (
            <iframe
              key={`${docData.docId}-${zoomPercent}`}
              src={pdfSrc}
              title={docData.fileName}
              className="w-full h-full min-h-[420px] bg-white border border-slate-200 rounded-lg"
            />
          )}
          {!loading && docData && !isImage && !isPdf && (
            <div className="m-auto bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-700">
                Preview unavailable for {docData.mimeType}. Use Download above to inspect the file.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

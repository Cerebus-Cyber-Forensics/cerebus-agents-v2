import { useId } from 'react';

interface CerebusAnimatedLogoProps {
  variant?: 'horizontal' | 'stacked' | 'emblem';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  intensity?: 'ambient' | 'active';
  className?: string;
}

interface StripeSegment {
  x: number;
  width: number;
  thickness: number;
}

interface StripeRow {
  y: number;
  segments: StripeSegment[];
}

/**
 * 11 isometric (+30deg) parallel stripe rows clipped to a pointy-top hexagon.
 * Thicker stepped segments sculpt the geometric "C" inside the hexagon,
 * matching the Cerebus Cyber Forensics emblem.
 */
const STRIPE_ROWS: StripeRow[] = [
  {
    y: -34,
    segments: [{ x: -52, width: 104, thickness: 2.5 }],
  },
  {
    y: -27.2,
    segments: [
      { x: -52, width: 32, thickness: 2.0 },
      { x: -20, width: 72, thickness: 4.9 },
    ],
  },
  {
    y: -20.4,
    segments: [
      { x: -52, width: 18, thickness: 2.1 },
      { x: -34, width: 86, thickness: 5.2 },
    ],
  },
  {
    y: -13.6,
    segments: [
      { x: -52, width: 54, thickness: 5.2 },
      { x: 2, width: 14, thickness: 2.0 },
      { x: 16, width: 36, thickness: 4.8 },
    ],
  },
  {
    y: -6.8,
    segments: [
      { x: -52, width: 42, thickness: 5.2 },
      { x: -10, width: 62, thickness: 2.0 },
    ],
  },
  {
    y: 0,
    segments: [
      { x: -52, width: 36, thickness: 5.2 },
      { x: -16, width: 68, thickness: 2.0 },
    ],
  },
  {
    y: 6.8,
    segments: [
      { x: -52, width: 42, thickness: 5.2 },
      { x: -10, width: 36, thickness: 2.0 },
      { x: 26, width: 26, thickness: 3.4 },
    ],
  },
  {
    y: 13.6,
    segments: [
      { x: -52, width: 58, thickness: 5.2 },
      { x: 6, width: 12, thickness: 2.0 },
      { x: 18, width: 34, thickness: 4.8 },
    ],
  },
  {
    y: 20.4,
    segments: [
      { x: -52, width: 14, thickness: 2.1 },
      { x: -38, width: 78, thickness: 5.2 },
      { x: 40, width: 12, thickness: 2.1 },
    ],
  },
  {
    y: 27.2,
    segments: [
      { x: -52, width: 28, thickness: 2.0 },
      { x: -24, width: 52, thickness: 4.8 },
      { x: 28, width: 24, thickness: 2.0 },
    ],
  },
  {
    y: 34,
    segments: [{ x: -52, width: 104, thickness: 2.8 }],
  },
];

function CerebusHexEmblem({
  className,
  intensity = 'ambient',
}: {
  className: string;
  intensity?: 'ambient' | 'active';
}) {
  const uid = useId().replace(/:/g, '');
  const clipId = `cerebus-hex-clip-${uid}`;
  const gradId = `cerebus-hex-grad-${uid}`;
  const sheenId = `cerebus-hex-sheen-${uid}`;

  const barClass =
    intensity === 'active'
      ? 'cerebus-stripe-bar--active'
      : 'cerebus-stripe-bar';

  return (
    <svg
      viewBox="0 0 100 100"
      className={`${className} shrink-0 overflow-visible`}
      role="img"
      aria-label="Cerebus Cyber Forensics Emblem"
    >
      <defs>
        <clipPath id={clipId}>
          <polygon points="50,4 89.8,27 89.8,73 50,96 10.2,73 10.2,27" />
        </clipPath>
        <linearGradient id={gradId} x1="25%" y1="0%" x2="75%" y2="100%">
          <stop offset="0%" stopColor="var(--cerebus-logo-deep, #020873)" />
          <stop offset="35%" stopColor="var(--cerebus-logo-cobalt, #0011e8)" />
          <stop offset="100%" stopColor="var(--cerebus-logo-cobalt, #0011e8)" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <g transform="translate(50 50) rotate(30)">
          {STRIPE_ROWS.map((row, rowIdx) => (
            <g
              key={row.y}
              className={barClass}
              style={{
                animationDelay: `${rowIdx * (intensity === 'active' ? 65 : 95)}ms`,
              }}
            >
              {row.segments.map((seg, segIdx) => (
                <rect
                  key={segIdx}
                  x={seg.x}
                  y={row.y - seg.thickness / 2}
                  width={seg.width}
                  height={seg.thickness}
                  rx={0.4}
                  fill={`url(#${gradId})`}
                />
              ))}
            </g>
          ))}
        </g>

        {/* Sweeping optical scan gleam across hexagon */}
        <rect
          x="-40"
          y="0"
          width="42"
          height="100"
          fill={`url(#${sheenId})`}
          className="cerebus-hex-sheen pointer-events-none"
        />
      </g>
    </svg>
  );
}

export function CerebusAnimatedLogo({
  variant = 'horizontal',
  size = 'md',
  intensity = 'ambient',
  className = '',
}: CerebusAnimatedLogoProps) {
  if (variant === 'emblem') {
    const dim =
      size === 'sm'
        ? 'w-7 h-7'
        : size === 'lg'
          ? 'w-14 h-14'
          : size === 'xl'
            ? 'w-20 h-20'
            : 'w-9 h-9';
    return (
      <span className={`inline-flex items-center cerebus-logo-group ${className}`}>
        <CerebusHexEmblem className={dim} intensity={intensity} />
      </span>
    );
  }

  if (variant === 'stacked') {
    const hexDim =
      size === 'sm'
        ? 'w-14 h-14'
        : size === 'lg'
          ? 'w-24 h-24'
          : size === 'xl'
            ? 'w-28 h-28'
            : 'w-20 h-20';
    const titleSize =
      size === 'sm'
        ? 'text-sm tracking-[0.26em]'
        : size === 'lg' || size === 'xl'
          ? 'text-[22px] tracking-[0.30em]'
          : 'text-lg tracking-[0.28em]';
    const subSize =
      size === 'sm'
        ? 'text-[8px] tracking-[0.22em]'
        : size === 'lg' || size === 'xl'
          ? 'text-[11px] tracking-[0.25em]'
          : 'text-[10px] tracking-[0.24em]';

    return (
      <div
        className={`inline-flex flex-col items-center text-center select-none cerebus-logo-group cerebus-brand-logo ${className}`}
      >
        <CerebusHexEmblem className={hexDim} intensity={intensity} />
        <div
          className="mt-2.5 flex flex-col items-center uppercase"
          style={{ color: 'var(--cerebus-logo-ink, #070d3a)' }}
        >
          <span
            className={`font-normal leading-none pl-[0.28em] ${titleSize}`}
          >
            CEREBUS
          </span>
          <span
            className={`font-normal leading-tight mt-2 pl-[0.24em] opacity-90 ${subSize}`}
          >
            CYBER
          </span>
          <span
            className={`font-normal leading-tight mt-0.5 pl-[0.24em] opacity-90 ${subSize}`}
          >
            FORENSICS
          </span>
        </div>
      </div>
    );
  }

  // Horizontal lockup for top headers & slide-out drawer
  const hexSize =
    size === 'sm'
      ? 'w-7 h-7'
      : size === 'lg'
        ? 'w-11 h-11'
        : 'w-9 h-9';
  const wordSize =
    size === 'sm'
      ? 'text-[13px] tracking-[0.22em]'
      : size === 'lg'
        ? 'text-base tracking-[0.24em]'
        : 'text-sm tracking-[0.22em]';
  const subWordSize =
    size === 'sm'
      ? 'text-[8px] tracking-[0.18em]'
      : size === 'lg'
        ? 'text-[10px] tracking-[0.2em]'
        : 'text-[9px] tracking-[0.18em]';

  return (
    <div
      className={`inline-flex items-center gap-2.5 select-none cerebus-logo-group cerebus-brand-logo ${className}`}
    >
      <CerebusHexEmblem className={hexSize} intensity={intensity} />
      <div
        className="flex flex-col uppercase leading-none"
        style={{ color: 'var(--cerebus-logo-ink, #070d3a)' }}
      >
        <span className={`font-semibold ${wordSize}`}>CEREBUS</span>
        <span className={`font-medium mt-1 opacity-85 ${subWordSize}`}>
          CYBER FORENSICS
        </span>
      </div>
    </div>
  );
}

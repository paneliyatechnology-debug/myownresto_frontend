import type { MenuItem } from '../../../types/pos';

interface DietaryBadgeProps {
  type: MenuItem['dietaryType'];
  showLabel?: boolean;
  size?: 'sm' | 'md';
}

const DIET_META: Record<
  MenuItem['dietaryType'],
  { label: string; color: string }
> = {
  veg: { label: 'Veg', color: '#15803D' },
  non_veg: { label: 'Non-Veg', color: '#B91C1C' },
  egg: { label: 'Egg', color: '#B45309' },
};

/**
 * Standard FSSAI-style dietary indicator rendered via inline SVG so global
 * utility-color overrides in index.css never alter semantic food colors.
 */
export function DietaryBadge({
  type,
  showLabel = false,
  size = 'md',
}: DietaryBadgeProps) {
  const meta = DIET_META[type] ?? DIET_META.veg;
  const px = size === 'sm' ? 14 : 16;

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5"
      title={meta.label}
      aria-label={meta.label}
    >
      <svg
        width={px}
        height={px}
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="3"
          fill="#FFFFFF"
          stroke={meta.color}
          strokeWidth="1.5"
        />
        {type === 'non_veg' ? (
          <path d="M8 4.2L11.8 11H4.2L8 4.2Z" fill={meta.color} />
        ) : (
          <circle cx="8" cy="8" r="3.4" fill={meta.color} />
        )}
      </svg>
      {showLabel && (
        <span
          className="text-[11px] font-semibold leading-none"
          style={{ color: meta.color }}
        >
          {meta.label}
        </span>
      )}
    </span>
  );
}

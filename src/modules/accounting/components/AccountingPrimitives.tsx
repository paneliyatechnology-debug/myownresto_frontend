import React from 'react';

export const accControlClass =
  'w-full rounded-[10px] border border-[#E5E7EB] bg-white px-3 py-2 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] outline-none transition-all duration-150 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 disabled:cursor-not-allowed disabled:bg-[#F9FAFB] disabled:text-[#9CA3AF] motion-reduce:transition-none';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 text-white shadow-xs hover:bg-indigo-700 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-indigo-500/30',
  secondary:
    'border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB] hover:border-[#D1D5DB] active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-indigo-500/15',
  ghost:
    'text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] active:scale-[0.99]',
  danger:
    'border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100/80 active:scale-[0.99]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-[10px]',
  md: 'h-9 px-3.5 text-[13px] rounded-[10px]',
};

export function AccButton({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-150 outline-none disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function AccCard({
  interactive = false,
  className = '',
  children,
}: {
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 motion-reduce:transition-none ${
        interactive ? 'hover:-translate-y-[1px] hover:shadow-[0_6px_16px_-6px_rgba(15,23,42,0.08)]' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}

type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-[#F3F4F6] text-[#4B5563]',
  success: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
  warning: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70',
  danger: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70',
  accent: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70',
};

export function AccBadge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${BADGE_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function AccountingSkeleton() {
  return (
    <div className="space-y-6 animate-pulse motion-reduce:animate-none">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-xl border border-[#E5E7EB] bg-white p-4">
            <div className="h-3 w-24 rounded bg-[#F3F4F6]" />
            <div className="mt-4 h-6 w-32 rounded bg-[#E5E7EB]" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-xl border border-[#E5E7EB] bg-white p-5">
        <div className="h-4 w-40 rounded bg-[#F3F4F6]" />
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-8 rounded-lg bg-[#F9FAFB]" />
          ))}
        </div>
      </div>
    </div>
  );
}

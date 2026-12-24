import type { ReactNode } from 'react';
import { WarningCircle as AlertCircle, Tray as Inbox } from '@phosphor-icons/react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-[#E7E8EE] bg-[#FAFAFC] text-[#686B78]',
  success: 'border-[#CDEFD8] bg-[#EAF8EF] text-[#16803D]',
  warning: 'border-[#F7D9A7] bg-[#FFF5E6] text-[#B96105]',
  danger: 'border-[#F7CDD0] bg-[#FDEDEE] text-[#C73940]',
  info: 'border-[#D4E2FF] bg-[#EEF4FF] text-[#4275D2]',
};

export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium leading-tight ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  breadcrumb,
  actions,
}: {
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E7E8EE] pb-3">
      <div>
        {breadcrumb && (
          <div className="text-[12px] font-medium text-[#9295A1]">{breadcrumb}</div>
        )}
        <h2 className="text-[17px] font-semibold tracking-tight text-[#202124]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-[#686B78]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`app-card ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0F0F5] px-4 py-3">
          <div>
            {title && <h3 className="text-[15px] font-semibold text-[#202124]">{title}</h3>}
            {subtitle && <p className="text-[12px] text-[#686B78]">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D9DAE3] bg-[#FAFAFC] px-6 py-10 text-center">
      <Inbox className="h-8 w-8 text-[#9295A1]" />
      <div className="mt-2 text-[13px] font-semibold text-[#202124]">{title}</div>
      {description && <p className="mt-1 max-w-sm text-[12px] text-[#686B78]">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="app-card px-4 py-8 text-center text-[13px] text-[#686B78]">
      {label}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
        >
          Retry
        </button>
      )}
    </div>
  );
}

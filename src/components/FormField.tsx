import React from 'react';

export function FieldLabel({
  label,
  hint,
  required,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 flex items-center justify-between text-[11px] font-semibold text-[#524D66]">
        <span>
          {label}
          {required && <span className="ml-0.5 text-rose-500">*</span>}
        </span>
        {hint && <span className="font-normal text-[#8C85A3]">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export function PageGuide({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-[#E9E4F5] bg-[#FAF8FF] px-4 py-2.5 text-xs text-[#524D66]">
      <strong className="font-semibold text-[#1B172B]">{title}:</strong> {description}
    </div>
  );
}

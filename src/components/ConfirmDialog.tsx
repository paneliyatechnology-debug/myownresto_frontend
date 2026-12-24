import { Warning as AlertTriangle, X } from '@phosphor-icons/react';
import { useState } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  onCancel: () => void;
  onConfirm: (inputValue?: string) => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  inputLabel,
  inputPlaceholder,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [val, setVal] = useState('');
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/35 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-sm rounded-2xl border border-[#E7E8EE] bg-white p-5 shadow-[0_18px_46px_-16px_rgba(32,33,36,0.28)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-lg p-2 ${
                danger ? 'bg-[#FDEDEE] text-[#E5484D]' : 'bg-[#FFF5E6] text-[#D97706]'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h3 className="text-[15px] font-semibold text-[#202124]">{title}</h3>
          </div>
          <button onClick={onCancel} className="rounded-lg p-1 text-[#9295A1] hover:bg-[#F1F2F6]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-[13px] leading-relaxed text-[#686B78]">{description}</p>

        {inputLabel && (
          <div className="mt-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">{inputLabel}</label>
            <input
              value={val}
              onChange={(e) => setVal(e.target.value)}
              placeholder={inputPlaceholder}
              className="app-control w-full"
            />
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setVal('');
              onCancel();
            }}
            className="app-secondary px-3.5 py-1.5 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={Boolean(inputLabel && !val.trim())}
            onClick={() => {
              const out = val.trim();
              setVal('');
              onConfirm(out || undefined);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
              danger ? 'bg-[#E5484D] hover:bg-[#CE3D43]' : 'bg-[#6D5DF6] hover:bg-[#5B4CE1]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

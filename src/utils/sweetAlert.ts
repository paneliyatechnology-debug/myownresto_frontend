import Swal from 'sweetalert2';

export interface ConfirmOptions {
  title: string;
  text?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

export async function confirmAction({
  title,
  text,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  danger = true,
}: ConfirmOptions): Promise<boolean> {
  const result = await Swal.fire({
    title,
    text,
    icon: danger ? 'warning' : 'question',
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: cancelText,
    reverseButtons: true,
    focusCancel: danger,
    buttonsStyling: false,
    customClass: {
      popup: '!rounded-2xl !border !border-[#E5E7EB] !bg-white !p-6 !shadow-xl !font-sans',
      title: '!text-base !font-semibold !text-[#111827]',
      htmlContainer: '!text-[13px] !text-[#6B7280]',
      actions: '!mt-4 !gap-2',
      confirmButton: danger
        ? 'inline-flex h-9 items-center justify-center rounded-[10px] bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-700'
        : 'inline-flex h-9 items-center justify-center rounded-[10px] bg-indigo-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-indigo-700',
      cancelButton:
        'inline-flex h-9 items-center justify-center rounded-[10px] border border-[#E5E7EB] bg-white px-4 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F9FAFB]',
    },
  });
  return result.isConfirmed;
}

export async function showSweetAlert(
  icon: 'success' | 'error' | 'info' | 'warning',
  title: string,
  text?: string,
): Promise<void> {
  await Swal.fire({
    icon,
    title,
    text,
    confirmButtonText: 'OK',
    buttonsStyling: false,
    customClass: {
      popup: '!rounded-2xl !border !border-[#E5E7EB] !bg-white !p-6 !shadow-xl !font-sans',
      title: '!text-base !font-semibold !text-[#111827]',
      htmlContainer: '!text-[13px] !text-[#6B7280]',
      confirmButton:
        'inline-flex h-9 items-center justify-center rounded-[10px] bg-indigo-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700',
    },
  });
}

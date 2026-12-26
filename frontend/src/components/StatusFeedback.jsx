import { Loader2, AlertCircle, X } from 'lucide-react';

export function LoadingBanner({ message }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2.5 rounded-[14px] border-2 border-[#1C2150] bg-[#FFFFFF] px-4 py-3 text-sm font-semibold text-[#1C2150]"
    >
      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#FF5533]" />
      <span>{message}</span>
    </div>
  );
}

export function ErrorBanner({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-2.5 rounded-[14px] border-2 border-[#1C2150] bg-[#FF5533] px-4 py-3 text-sm font-semibold text-[#1C2150]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#1C2150]" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="rounded-lg p-1 text-[#1C2150] hover:bg-[#1C2150]/10"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

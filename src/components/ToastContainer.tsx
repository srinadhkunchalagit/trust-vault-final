import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const styles =
          toast.type === 'success'
            ? 'bg-[#FFFFFF] border-[#ABEFC6] text-[#1D2939]'
            : toast.type === 'error'
              ? 'bg-[#FFFFFF] border-[#FECDCA] text-[#1D2939]'
              : toast.type === 'warning'
                ? 'bg-[#FFFFFF] border-[#FEDF89] text-[#1D2939]'
                : 'bg-[#FFFFFF] border-[#D1E0F6] text-[#1D2939]';

        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error'
              ? AlertCircle
              : toast.type === 'warning'
                ? AlertTriangle
                : Info;

        const iconColor =
          toast.type === 'success'
            ? 'text-[#16A34A]'
            : toast.type === 'error'
              ? 'text-[#D92D20]'
              : toast.type === 'warning'
                ? 'text-[#D97706]'
                : 'text-[#6B91C9]';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-sm transition-all ${styles}`}
          >
            <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#1D2939]">{toast.title}</p>
              {toast.message && <p className="text-xs text-[#667085] mt-0.5 leading-relaxed">{toast.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-[#667085] hover:text-[#1D2939] p-1 rounded-md transition-colors shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

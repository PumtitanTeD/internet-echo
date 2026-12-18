import { createPortal } from 'react-dom';
import { useToast } from '../state/ToastContext';
import { IconAlertCircle, IconCheck, IconInfo, IconWarning, IconClose } from './icons';

export function Toasts() {
  const { toasts, dismiss } = useToast();
  if (toasts.length === 0) return null;
  return createPortal(
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`}>
          <span className="toast__icon" aria-hidden="true">
            {toast.kind === 'success' && <IconCheck />}
            {toast.kind === 'warn' && <IconWarning />}
            {toast.kind === 'error' && <IconAlertCircle />}
            {toast.kind === 'info' && <IconInfo />}
          </span>
          <span className="toast__message">{toast.message}</span>
          <button
            type="button"
            className="toast__close"
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            <IconClose size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

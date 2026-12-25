import { useCallback, useRef, useState } from 'react';

export interface ToastItem {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
  tone?: 'default' | 'error';
  /** A new toast replaces any visible toast of the same group. */
  group?: string;
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (message: string, opts: { action?: ToastItem['action']; tone?: ToastItem['tone']; group?: string } = {}) => {
      const id = ++seq.current;
      setToasts((t) => [...t.filter((x) => !opts.group || x.group !== opts.group).slice(-3), { id, message, ...opts }]);
      window.setTimeout(() => dismiss(id), opts.action ? 7000 : 4200);
    },
    [dismiss],
  );
  return { toasts, push, dismiss };
}

export function Toasts({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast" data-testid="toast" data-tone={t.tone ?? 'default'}>
          <span>{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="toast-action"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

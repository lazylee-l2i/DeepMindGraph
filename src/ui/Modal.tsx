import { useEffect, useRef, type ReactNode } from 'react';

const FOCUSABLE = 'button:not([disabled]), input, [tabindex]:not([tabindex="-1"])';

/** Dialog shell: traps focus, closes on Esc / backdrop. The caller restores canvas focus in onClose. */
export function Modal({
  testId,
  label,
  onClose,
  children,
  className = '',
}: {
  testId: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const first = el.querySelector<HTMLElement>('input, [data-autofocus]');
    (first ?? el).focus();
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'Tab') {
            const f = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)];
            if (!f.length) {
              e.preventDefault();
              return;
            }
            const i = f.indexOf(document.activeElement as HTMLElement);
            const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i === f.length - 1 ? 0 : i + 1;
            e.preventDefault();
            f[next]!.focus();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

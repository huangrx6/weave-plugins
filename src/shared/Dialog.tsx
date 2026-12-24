import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import './dialog.css';

type DialogProps = {
  title: string;
  icon?: LucideIcon;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  danger?: boolean;
  wide?: boolean;
};

/** Use the browser's top layer, inert background and focus restoration within this plugin. */
export function Dialog({ title, icon: Icon, children, onClose, busy, danger, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const field = dialog.querySelector<HTMLInputElement>('input:not(:disabled)');
    if (field) {
      field.focus();
      field.select();
    } else dialog.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      className="plugin-dialog"
      data-danger={danger || undefined}
      data-wide={wide || undefined}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header>
        {Icon && <Icon aria-hidden="true" />}
        <h2 id={heading}>{title}</h2>
        <button type="button" className="dialog-close" disabled={busy} aria-label="关闭" onClick={onClose}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}

type ActionProps = {
  cancel?: string;
  confirm: string;
  busy?: boolean;
  disabled?: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export function DialogActions({ cancel = '取消', confirm, busy, disabled, onClose, onConfirm }: ActionProps) {
  return (
    <footer className="dialog-actions">
      <button type="button" data-cancel disabled={busy} onClick={onClose}>
        {cancel}
      </button>
      <button type="button" data-confirm disabled={busy || disabled} onClick={onConfirm}>
        {busy ? '处理中…' : confirm}
      </button>
    </footer>
  );
}

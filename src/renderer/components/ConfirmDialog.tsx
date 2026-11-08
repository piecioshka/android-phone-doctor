import { useLayoutEffect, useRef } from 'react';
import { useT } from '../i18n';

interface ConfirmDialogProps {
  open: boolean;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A short native confirmation; Esc cancels and focus returns to the opener. */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const { open } = props;
  // Before the first paint, so the dialog and its dim appear in the same frame.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (el && open && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
    }
    if (el && !open && el.open) {
      el.close();
    }
  }, [open]);
  const handleClose = (): void => {
    props.onCancel();
    if (opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  };
  return (
    <dialog ref={dialog} className="confirm-dialog" onClose={handleClose}>
      <p className="dialog-title">{props.message}</p>
      <div className="actions">
        <button
          type="button"
          className="button button-primary confirm-yes"
          onClick={() => {
            props.onConfirm();
            dialog.current?.close();
          }}
        >
          {props.confirmLabel}
        </button>
        <button
          type="button"
          className="button confirm-no"
          onClick={() => dialog.current?.close()}
        >
          {t('settings.confirmNo')}
        </button>
      </div>
    </dialog>
  );
}

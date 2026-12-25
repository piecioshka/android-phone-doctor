import { useLayoutEffect, useRef } from 'react';
import { useT } from '../i18n';

interface ShortcutSheetProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutSheet({ open, onClose }: ShortcutSheetProps) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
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
    onClose();
    if (opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  };
  return (
    <dialog
      ref={dialog}
      className="shortcut-sheet"
      aria-labelledby="shortcut-title"
      onClose={handleClose}
    >
      <p id="shortcut-title" className="dialog-title">
        {t('shortcuts.title')}
      </p>
      <dl className="shortcut-list">
        <dt>
          <kbd>?</kbd>
        </dt>
        <dd>{t('shortcuts.help')}</dd>
        <dt>
          <kbd>D</kbd>
        </dt>
        <dd>{t('shortcuts.theme')}</dd>
        <dt>
          <kbd>Esc</kbd>
        </dt>
        <dd>{t('shortcuts.close')}</dd>
      </dl>
      <p className="muted">{t('shortcuts.hint')}</p>
    </dialog>
  );
}

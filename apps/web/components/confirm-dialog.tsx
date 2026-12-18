'use client';

import { ReactNode, useEffect, useRef } from 'react';

export interface ConfirmRequest {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Shows the confirm button in red, for removing or leaving without saving. */
  danger?: boolean;
}

/**
 * The console's own confirm box, in place of the browser's window.confirm():
 * it matches the design, names the file, and says what happens next.
 * Built on <dialog>, so focus stays inside and Escape cancels.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger,
  onClose,
}: ConfirmRequest & { onClose: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // The safe choice gets focus, so a stray Enter doesn't remove anything.
    cancelRef.current?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose(false);
      }}
      onClick={(event) => {
        // A click on the dimmed backdrop (the dialog element itself) cancels.
        if (event.target === ref.current) onClose(false);
      }}
    >
      <div className="dialog-body">
        <h2 id="confirm-title">{title}</h2>
        {body && <div className="dialog-text">{body}</div>}
        <div className="dialog-actions">
          <button ref={cancelRef} type="button" className="button quiet" onClick={() => onClose(false)}>
            {cancelLabel}
          </button>
          <button type="button" className={danger ? 'button danger' : 'button'} onClick={() => onClose(true)}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

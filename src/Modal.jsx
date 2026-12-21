import { useLayoutEffect, useRef } from 'react';

export function Modal({ children, onClose, title, className = '', initialFocusRef }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal?.();
    initialFocusRef?.current?.focus({ preventScroll: true });
    return () => {
      dialog.close?.();
      if (!dialog.contains(opener) && opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [initialFocusRef]);

  return (
    <dialog ref={ref} className={'dialog ' + className} aria-labelledby={title} open={typeof HTMLDialogElement.prototype.showModal !== 'function' ? true : undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      {children}
    </dialog>
  );
}

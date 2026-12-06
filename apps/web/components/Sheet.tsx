"use client";

// Bottom sheet built on <dialog>.showModal(): the page behind is dimmed and
// inert, focus stays inside, Escape and the close button close it. Grabber,
// a Fraunces title and a round close button sit at the top. On wide screens
// it stays within the 45rem app column.
import { useEffect, useId, useRef } from "react";
import { XIcon } from "./icons";

export default function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // A click on the dimmed backdrop (the dialog element itself) closes it.
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-0 mx-auto mt-auto max-h-[90dvh] w-full max-w-[45rem] overflow-y-auto rounded-t-[28px] bg-cream p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3">
        <div aria-hidden="true" className="mx-auto h-1.5 w-11 rounded-full bg-field" />
        <div className="mt-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="font-display text-[1.75rem] font-bold leading-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-line bg-paper hover:bg-sage-soft"
          >
            <XIcon width={20} height={20} />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}

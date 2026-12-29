"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

export function Dialog({
  title,
  description,
  size,
  footer,
  onClose,
  onSubmit,
  locked = false,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  size?: "large" | "extra-large";
  footer?: ReactNode;
  onClose: () => void;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  /** Keeps the dialog open while its request is running. */
  locked?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  function close() {
    if (!locked) onClose();
  }

  const content = (
    <>
      <div className="dialog-heading">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={close}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3.5 3.5l9 9M12.5 3.5l-9 9"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-footer">{footer}</div>}
    </>
  );

  return (
    <dialog
      ref={dialog}
      className={"dialog " + (size ?? "")}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // File inputs inside the dialog emit their own bubbling cancel event.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {onSubmit ? (
        <form className="dialog-frame" onSubmit={onSubmit} noValidate>
          {content}
        </form>
      ) : (
        <div className="dialog-frame">{content}</div>
      )}
    </dialog>
  );
}

export function NameDialog({
  title,
  description,
  label,
  submit,
  value,
  placeholder,
  pending,
  onSave,
  onClose,
}: {
  title: string;
  description?: string;
  label: string;
  submit: string;
  value?: string;
  placeholder?: string;
  pending: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const id = useId();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (name) return onSave(name);
    setError("Enter a name.");
    event.currentTarget.querySelector("input")?.focus();
  }

  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      onSubmit={save}
      locked={pending}
      footer={
        <>
          <button className="button" type="button" disabled={pending} onClick={onClose}>
            Cancel
          </button>
          <button className="button primary" type="submit" disabled={pending}>
            {pending ? "Saving…" : submit}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          name="name"
          data-autofocus
          autoComplete="off"
          defaultValue={value}
          placeholder={placeholder}
          disabled={pending}
          aria-invalid={!!error}
          aria-describedby={error ? id + "-error" : undefined}
          onChange={() => setError("")}
        />
        {error && (
          <p id={id + "-error"} className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  confirm,
  pending,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  confirm: string;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      locked={pending}
      footer={
        <>
          <button
            className="button"
            type="button"
            data-autofocus
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="button danger-fill"
            type="button"
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? "Deleting…" : confirm}
          </button>
        </>
      }
    >
      <p>{children}</p>
    </Dialog>
  );
}

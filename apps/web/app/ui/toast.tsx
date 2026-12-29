"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ToastMessage = { message: string; error: boolean };
type Notification = ToastMessage & { id: number };
const toastDurationMs = 3_000;
const ToastContext = createContext<((notification: ToastMessage) => void) | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const nextId = useRef(0);
  const notify = useCallback((notification: ToastMessage) => {
    const id = nextId.current++;
    setNotifications((current) => [...current, { ...notification, id }]);
  }, []);
  const dismiss = useCallback((id: number) => {
    setNotifications((current) => current.filter((notification) => notification.id !== id));
  }, []);

  const viewport = useRef<HTMLDivElement>(null);
  const newest = notifications.at(-1)?.id;

  useEffect(() => {
    const element = viewport.current;
    if (!element || newest === undefined) return;
    // Reopening moves the popover above any dialog opened since the last notification.
    element.showPopover();
    return () => element.hidePopover();
  }, [newest]);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div ref={viewport} className="toast-viewport" popover="manual">
        {notifications.map((notification) => (
          <Toast key={notification.id} notification={notification} dismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const notify = useContext(ToastContext);
  if (!notify) throw new Error("Toast notifications require ToastProvider.");
  return notify;
}

function Toast({
  notification: { id, message, error },
  dismiss,
}: {
  notification: Notification;
  dismiss: (id: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(toastDurationMs);
  const paused = hovered || focused;

  useEffect(() => {
    if (paused) return;
    const startedAt = performance.now();
    const duration = remaining.current;
    const timer = window.setTimeout(() => dismiss(id), duration);

    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, duration - (performance.now() - startedAt));
    };
  }, [dismiss, id, paused]);

  return (
    <div
      className={error ? "toast toast-error" : "toast"}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
    >
      <span className="toast-icon" aria-hidden="true">
        {error ? "!" : "✓"}
      </span>
      <p className="toast-message" role={error ? "alert" : "status"}>
        {message}
      </p>
      <button
        className="toast-dismiss"
        type="button"
        aria-label="Dismiss notification"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={() => dismiss(id)}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}

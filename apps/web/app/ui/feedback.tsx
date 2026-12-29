import type { ReactNode } from "react";

export type Tone = "green" | "red" | "blue" | "amber";

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="notice red" role="alert">
      <span>{message}</span>
      <button className="text-button" type="button" onClick={retry}>
        Retry
      </button>
    </div>
  );
}

export function Busy({ children }: { children: ReactNode }) {
  return (
    <div className="notice blue" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && <div className="button-row">{action}</div>}
    </div>
  );
}

export function Chip({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <span className={"chip " + (tone ?? "")}>{children}</span>;
}

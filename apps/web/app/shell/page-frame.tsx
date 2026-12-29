import Link from "next/link";
import type { ReactNode } from "react";

export function Page({
  section,
  parent,
  title,
  description,
  actions,
  tabs,
  children,
}: {
  section: string;
  parent?: { label: string; href: string };
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <nav className="topbar" aria-label="Breadcrumb">
        {parent && (
          <>
            <Link href={parent.href}>{parent.label}</Link>
            <span aria-hidden="true">/</span>
          </>
        )}
        <span aria-current="page">{section}</span>
      </nav>
      <header className="page-header">
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="button-row">{actions}</div>}
      </header>
      {tabs}
      <div className="page-body">{children}</div>
    </>
  );
}

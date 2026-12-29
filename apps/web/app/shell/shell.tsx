"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { projectsPath, type Project } from "../knowledge-base/api";
import { useCollection } from "../knowledge-base/use-api";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { readLastProject, saveLastProject } from "./last-project";
import { ProjectContext } from "./project-context";
import { sectionGroups } from "./sections";

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { collection, refresh } = useCollection<Project>(projectsPath);
  const { projectId } = useParams<{ projectId?: string }>();
  const pathname = usePathname();
  const [lastId, setLastId] = useState<string | null>(null);
  const projects = collection?.items ?? [];
  const current = projectId
    ? projects.find(({ id }) => id === projectId)
    : (projects.find(({ id }) => id === lastId) ?? projects[0]);
  const currentId = projectId && current?.id;

  useEffect(() => {
    if (currentId) saveLastProject(currentId);
    setLastId(readLastProject());
  }, [currentId]);

  let content = children;
  if (projectId && !current) {
    content = (
      <div className="page-body">
        {!collection && <Busy>Loading project…</Busy>}
        {collection?.error && <LoadError message={collection.error} retry={refresh} />}
        {collection && !collection.error && (
          <EmptyState
            title="Project not found"
            action={
              <Link className="button primary" href="/projects">
                Open projects
              </Link>
            }
          >
            It may have been deleted.
          </EmptyState>
        )}
      </div>
    );
  }

  return (
    <ProjectContext.Provider
      value={{ projects, loading: !collection, error: collection?.error, refresh, current }}
    >
      <div className="app-frame">
        <aside className="app-sidebar">
          <Link className="brand" href="/projects">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="#fff" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="#2f6bed" />
              <rect x="8" y="8" width="5" height="5" rx="1" />
              <rect x="15" y="8" width="5" height="5" rx="1" />
              <rect x="8" y="15" width="5" height="5" rx="1" />
              <rect x="15" y="15" width="5" height="5" rx="1" opacity=".5" />
            </svg>
            RAG Engineering Lab
          </Link>
          <Link
            className="project-switch"
            href="/projects"
            aria-current={projectId ? undefined : "page"}
          >
            <span>
              <small>Project</small>
              {current?.name ?? (collection ? "No project" : "Loading…")}
            </span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              stroke="#697187"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M4 5.5 7 2.5l3 3M4 8.5l3 3 3-3" />
            </svg>
          </Link>
          {current && (
            <nav className="app-nav" aria-label="Workspace">
              {sectionGroups.map((group) => (
                <div key={group.label}>
                  <h2>{group.label}</h2>
                  {group.sections.map(({ slug, label, icon }) => {
                    const href = "/projects/" + encodeURIComponent(current.id) + "/" + slug;
                    const active = pathname === href || pathname.startsWith(href + "/");
                    return (
                      <Link key={slug} href={href} aria-current={active ? "page" : undefined}>
                        {icon}
                        {label}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
          )}
        </aside>
        <main className="app-main" key={projectId ?? ""}>
          {content}
        </main>
      </div>
    </ProjectContext.Provider>
  );
}

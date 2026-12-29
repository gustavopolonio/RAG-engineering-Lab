"use client";

import { createContext, useContext } from "react";
import type { Project } from "../knowledge-base/api";
import { projectsPath } from "../knowledge-base/api";

type Projects = {
  projects: Project[];
  loading: boolean;
  error?: string;
  refresh: () => void;
  /** The project in the address, or the last one opened on the Projects page. */
  current?: Project;
};

export const ProjectContext = createContext<Projects | null>(null);

export function useProjects() {
  const value = useContext(ProjectContext);
  if (!value) throw new Error("Project data requires the workspace shell.");
  return value;
}

/** For pages inside a project, which the shell renders only once the project has loaded. */
export function useProject() {
  const { current } = useProjects();
  if (!current) throw new Error("This page requires a project.");
  const id = encodeURIComponent(current.id);
  return { project: current, apiPath: projectsPath + "/" + id, pagePath: "/projects/" + id };
}

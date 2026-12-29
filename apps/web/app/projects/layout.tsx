import type { ReactNode } from "react";
import { WorkspaceShell } from "../shell/shell";

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}

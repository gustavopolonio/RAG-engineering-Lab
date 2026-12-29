"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { projectsPath, type Project } from "./knowledge-base/api";
import { useCollection } from "./knowledge-base/use-api";
import { readLastProject } from "./shell/last-project";
import { Busy, LoadError } from "./ui/feedback";

export default function Home() {
  const { collection, refresh } = useCollection<Project>(projectsPath);
  const router = useRouter();

  useEffect(() => {
    if (!collection || collection.error) return;
    const lastId = readLastProject();
    const project = collection.items.find(({ id }) => id === lastId) ?? collection.items[0];
    router.replace(project ? `/projects/${project.id}/knowledge-bases` : "/projects");
  }, [collection, router]);

  return (
    <main className="page-body">
      {collection?.error ? (
        <LoadError message={collection.error} retry={refresh} />
      ) : (
        <Busy>Loading projects…</Busy>
      )}
    </main>
  );
}

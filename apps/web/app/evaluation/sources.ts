"use client";

import { useCallback, useEffect, useState } from "react";
import { request, type KnowledgeBase, type SourceDocument } from "../knowledge-base/api";
import { messageFor } from "../knowledge-base/use-api";
import type { EvaluationSource } from "./types";

export function useEvaluationSources(projectPath: string) {
  const [catalog, setCatalog] = useState<{ items: EvaluationSource[]; error?: string }>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const basesPath = projectPath + "/knowledge-bases";
        const bases = await request<KnowledgeBase[]>(basesPath, { signal });
        const sources = await Promise.all(
          bases.map(async (base) => {
            const documents = await request<SourceDocument[]>(
              basesPath + "/" + encodeURIComponent(base.id) + "/documents",
              { signal },
            );
            return documents
              .filter(({ deletedAt }) => !deletedAt)
              .map(({ documentVersionId, filename, version }) => ({
                id: documentVersionId,
                filename,
                version,
                knowledgeBase: base.name,
              }));
          }),
        );
        if (!signal.aborted) setCatalog({ items: sources.flat() });
      } catch (error) {
        if (!signal.aborted)
          setCatalog((previous) => ({ items: previous?.items ?? [], error: messageFor(error) }));
      }
    }
    void load();
    return () => controller.abort();
  }, [projectPath, revision]);

  return { catalog, refresh };
}

export function sourceLabel(source: EvaluationSource) {
  return `${source.knowledgeBase} / ${source.filename}, version ${source.version}`;
}

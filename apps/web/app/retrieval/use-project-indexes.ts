"use client";

import { useMemo } from "react";
import type { KnowledgeBase } from "../knowledge-base/api";
import { useNestedCollection } from "../knowledge-base/use-api";
import type { IndexVersion } from "./types";

/** Names the index and knowledge base behind a pipeline version. Empty until it loads. */
export function useProjectIndexes(projectPath: string) {
  const { collection } = useNestedCollection<KnowledgeBase, IndexVersion>(
    projectPath + "/knowledge-bases",
    "index-versions",
  );
  return useMemo(
    () =>
      new Map(
        collection?.items.flatMap(({ parent, items }) =>
          items.map((index) => [index.indexVersionId, { index, knowledgeBase: parent.name }]),
        ),
      ),
    [collection],
  );
}

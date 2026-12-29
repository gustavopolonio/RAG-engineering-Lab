"use client";

import { useEffect, useState } from "react";
import { useResource } from "../knowledge-base/use-api";
import { RankedMatches } from "../retrieval/ranked-matches";
import { Facts, PanelHeading, Segments } from "../ui/display";
import { Busy, Chip, LoadError } from "../ui/feedback";
import { codeLabel, formatCost, formatCount, formatDuration } from "../ui/format";
import { MetricTiles } from "../ui/metric-tiles";
import {
  indexUnavailable,
  isInsufficient,
  RunAnswer,
  RunContext,
  showContextSource,
  type SavedRetrieval,
  type SavedRunDetails,
} from "./run-evidence";

type EvidenceView = "context" | "chunks" | "trace";

export function PipelineRunDetails({
  path,
  runId,
  versionNumber,
  query,
  failed,
}: {
  path: string;
  runId: string;
  versionNumber: number;
  query: string;
  failed: boolean;
}) {
  const { resource, refresh } = useResource<SavedRunDetails>(path);
  const [view, setView] = useState<EvidenceView>("context");
  const [cited, setCited] = useState<{ sourceId: string }>();

  useEffect(() => {
    if (cited) showContextSource(runId, cited.sourceId);
  }, [cited, runId]);

  if (!resource) return <Busy>Loading saved run details…</Busy>;
  if (resource.error !== undefined) {
    return (
      <>
        <LoadError message={resource.error} retry={refresh} />
        <p className="hint">
          Run ID <code>{runId}</code>
        </p>
      </>
    );
  }

  const { context, durationMs, generation, indexVersionId, retrieval } = resource.value;
  const unavailable = generation.reasonCode === indexUnavailable;
  const insufficient = isInsufficient(generation);
  const telemetry = generation.result?.telemetry;

  return (
    <div className="columns">
      <section className="panel wide-answer" aria-label="Answer">
        <PanelHeading
          title={insufficient ? "Insufficient evidence" : "Answer"}
          aside={
            failed ? (
              <Chip tone="red">Failed</Chip>
            ) : unavailable || !(generation.result || insufficient) ? (
              <Chip tone="red">Unavailable</Chip>
            ) : insufficient ? (
              <Chip tone="amber">Abstained</Chip>
            ) : (
              <Chip tone="green">Answered</Chip>
            )
          }
        >
          Version {versionNumber}, “{query}”
        </PanelHeading>
        <div className="stack">
          <RunAnswer
            generation={generation}
            sources={context.sources}
            onCite={(sourceId) => {
              setView("context");
              setCited({ sourceId });
            }}
          />
          <MetricTiles
            items={[
              { label: "Run duration", value: formatDuration(durationMs) },
              ...(generation.status === "skipped"
                ? []
                : [
                    { label: "Generation time", value: formatDuration(telemetry?.latencyMs) },
                    { label: "Input tokens", value: formatCount(telemetry?.inputTokens) },
                    { label: "Output tokens", value: formatCount(telemetry?.outputTokens) },
                    { label: "Estimated cost", value: formatCost(telemetry?.estimatedCost) },
                  ]),
            ]}
          />
          {generation.status === "skipped" && (
            <p className="muted">Generation was skipped for this run.</p>
          )}
          <p className="hint">
            Run ID <code>{runId}</code>
          </p>
        </div>
      </section>
      <section className="panel stack" aria-label="Evidence">
        <Segments<EvidenceView>
          label="Evidence view"
          choices={[
            { id: "context", label: "Sent to model" },
            { id: "chunks", label: "All retrieved" },
            { id: "trace", label: "Retrieval trace" },
          ]}
          value={view}
          onChange={setView}
        />
        {view === "context" && (
          <RunContext
            sources={context.sources}
            citations={generation.result?.citations}
            selectedId={cited?.sourceId}
            runId={runId}
          />
        )}
        {view === "chunks" &&
          (retrieval.matches?.length ? (
            <RankedMatches matches={retrieval.matches} />
          ) : (
            <p className="notice">{retrievalMessage(retrieval)}</p>
          ))}
        {view === "trace" && (
          <RetrievalTrace indexVersionId={indexVersionId} retrieval={retrieval} />
        )}
      </section>
    </div>
  );
}

function retrievalMessage({ matches, reasonCode, status }: SavedRetrieval) {
  if (reasonCode === indexUnavailable) {
    return "A source was deleted from this run’s index. The saved retrieval results are unavailable.";
  }
  if (reasonCode === "PIPELINE_RUN_INTERRUPTED") return "The pipeline run was interrupted.";
  if (status === "failed") return "Retrieval failed before results could be saved.";
  if (status === "skipped") return "Retrieval was skipped.";
  if (matches === null) return "Saved retrieval results are unavailable for this run.";
  if (matches.length === 0) return "No chunks matched this run.";
}

function RetrievalTrace({
  indexVersionId,
  retrieval,
}: {
  indexVersionId: string;
  retrieval: SavedRetrieval;
}) {
  const { matchCount, reasonCode, settings, status } = retrieval;
  const message = retrievalMessage(retrieval);
  return (
    <>
      <Facts
        items={[
          ["Retrieval status", codeLabel(status)],
          ["Matches returned", matchCount ?? "Unavailable"],
          ["Index version", indexVersionId],
          [
            "Similarity metric",
            settings?.metric === "cosine" ? "Cosine similarity" : "Unavailable",
          ],
          ["Top K", settings?.topK ?? "Unavailable"],
          [
            "Minimum similarity",
            settings ? (settings.minSimilarity ?? "No cutoff") : "Unavailable",
          ],
        ]}
      />
      {message && <p className="notice">{message}</p>}
      {reasonCode && (
        <p className="muted">
          Reason code <code>{reasonCode}</code>
        </p>
      )}
    </>
  );
}

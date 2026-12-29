"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiRequestError, jsonRequest, request } from "../knowledge-base/api";
import { messageFor, useCollection } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { useSelection } from "../shell/use-selection";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import { formatDate } from "../ui/format";
import { PipelineRunDetails } from "./run-details";
import type { Pipeline, PipelineRunResult, PipelineVersion } from "./types";

type RunState = { versionId: string; query: string } & (
  | { status: "running" }
  | { status: "failed"; message: string; runId: string | null }
  | { status: "completed"; runId: string }
);

export function PlaygroundPage() {
  const { apiPath, pagePath } = useProject();
  const pipelinesPath = apiPath + "/pipelines";
  const { collection, refresh } = useCollection<Pipeline>(pipelinesPath);
  const { selection } = useSelection();
  const [query, setQuery] = useState("");
  const pipelines = collection?.items ?? [];
  const pipeline = pipelines.find(({ id }) => id === selection("pipeline")) ?? pipelines[0];

  if (pipeline) {
    return (
      <PipelinePlayground
        pipelines={pipelines}
        pipeline={pipeline}
        versionsPath={pipelinesPath + "/" + encodeURIComponent(pipeline.id) + "/versions"}
        pipelinesHref={pagePath + "/pipelines?pipeline=" + encodeURIComponent(pipeline.id)}
        query={query}
        setQuery={setQuery}
      />
    );
  }
  return (
    <PlaygroundFrame>
      {!collection && <Busy>Loading pipelines…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && <NoVersion href={pagePath + "/pipelines"} />}
    </PlaygroundFrame>
  );
}

function PlaygroundFrame({ actions, children }: { actions?: ReactNode; children: ReactNode }) {
  return (
    <Page
      section="Playground"
      title="Playground"
      description="Run one question through a published pipeline and check the evidence behind the answer."
      actions={actions}
    >
      {children}
    </Page>
  );
}

function NoVersion({ href }: { href: string }) {
  return (
    <EmptyState
      title="No version to run"
      action={
        <Link className="button primary" href={href}>
          Open pipelines
        </Link>
      }
    >
      Publish a version with an index to run a question.
    </EmptyState>
  );
}

function PipelinePlayground({
  pipelines,
  pipeline,
  versionsPath,
  pipelinesHref,
  query,
  setQuery,
}: {
  pipelines: Pipeline[];
  pipeline: Pipeline;
  versionsPath: string;
  pipelinesHref: string;
  query: string;
  setQuery: (query: string) => void;
}) {
  const { collection, refresh } = useCollection<PipelineVersion>(versionsPath);
  const { selection, select } = useSelection();
  const [run, setRun] = useState<RunState>();
  const inFlight = useRef<AbortController>(null);
  const error = collection?.error;
  const eligible = (collection?.items ?? []).filter(
    ({ indexVersionId }) => indexVersionId !== null,
  );
  const version = eligible.find(({ id }) => id === selection("version")) ?? eligible[0];
  const current = run?.versionId === version?.id ? run : undefined;
  const running = run?.status === "running";
  const savedRun = current?.status === "running" ? undefined : current;

  useEffect(() => () => inFlight.current?.abort(), []);

  async function runVersion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = query.trim();
    if (inFlight.current || !version || !question || error) return;
    const controller = new AbortController();
    const submitted = { versionId: version.id, query: question };
    inFlight.current = controller;
    setRun({ ...submitted, status: "running" });
    try {
      const result = await request<PipelineRunResult>(
        versionsPath + "/" + encodeURIComponent(version.id) + "/runs",
        { ...jsonRequest("POST", { query: question }), signal: controller.signal },
      );
      if (!controller.signal.aborted)
        setRun({ ...submitted, status: "completed", runId: result.runId });
    } catch (failure) {
      if (!controller.signal.aborted) {
        const runId =
          failure instanceof ApiRequestError ? failure.headers.get("Pipeline-Run-Id") : null;
        setRun({ ...submitted, status: "failed", message: messageFor(failure), runId });
      }
    } finally {
      inFlight.current = null;
    }
  }

  return (
    <PlaygroundFrame
      actions={
        <>
          <select
            className="picker"
            aria-label="Pipeline"
            value={pipeline.id}
            disabled={running}
            onChange={(event) => select({ pipeline: event.target.value, version: "" })}
          >
            {pipelines.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {version && (
            <select
              className="picker"
              aria-label="Pipeline version"
              value={version.id}
              disabled={running}
              onChange={(event) => select({ pipeline: pipeline.id, version: event.target.value })}
            >
              {eligible.map(({ id, version, createdAt }) => (
                <option key={id} value={id}>
                  Version {version}, {formatDate(createdAt)}
                </option>
              ))}
            </select>
          )}
        </>
      }
    >
      {!collection && <Busy>Loading versions…</Busy>}
      {error && <LoadError message={error} retry={refresh} />}
      {collection && !error && !version && <NoVersion href={pipelinesHref} />}
      {version && (
        <form className="panel" onSubmit={runVersion}>
          <fieldset className="question-form" disabled={running || !!error}>
            <label className="field">
              <span>Question</span>
              <textarea
                required
                rows={2}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="What is the return window?"
              />
            </label>
            <button className="button primary" type="submit" disabled={!query.trim()}>
              {running ? "Running…" : "Run pipeline"}
            </button>
          </fieldset>
        </form>
      )}
      {running && <Busy>Retrieving sources and generating an answer…</Busy>}
      {current?.status === "failed" && (
        <p className="notice red" role="alert">
          {current.message}
        </p>
      )}
      {version && savedRun?.runId && (
        <PipelineRunDetails
          key={savedRun.runId}
          path={`${versionsPath}/${encodeURIComponent(savedRun.versionId)}/runs/${encodeURIComponent(savedRun.runId)}`}
          runId={savedRun.runId}
          versionNumber={version.version}
          query={savedRun.query}
          failed={savedRun.status === "failed"}
        />
      )}
    </PlaygroundFrame>
  );
}

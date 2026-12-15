"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { LoadError } from "../knowledge-base/feedback";
import { messageFor } from "../knowledge-base/use-api";
import { PipelineRunRetrieval } from "./run-retrieval";
import type { PipelineRunResult, PipelineVersion } from "./types";

type RunState = { versionId: string; query: string } & (
  | { status: "running" }
  | { status: "failed"; message: string }
  | { status: "completed"; result: PipelineRunResult }
);

export function PipelinePlayground({
  versionsPath,
  versions,
  selectedId,
  onSelect,
  loading,
  error,
  retry,
}: {
  versionsPath: string;
  versions: PipelineVersion[];
  selectedId: string;
  onSelect: (id: string) => void;
  loading: boolean;
  error?: string;
  retry: () => void;
}) {
  const [query, setQuery] = useState("");
  const [run, setRun] = useState<RunState>();
  const inFlight = useRef<AbortController>(null);
  const eligible = versions.filter(({ indexVersionId }) => indexVersionId !== null);
  const version = eligible.find(({ id }) => id === selectedId) ?? eligible[0];
  const current = run?.versionId === version?.id ? run : undefined;
  const running = run?.status === "running";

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
      if (!controller.signal.aborted) setRun({ ...submitted, status: "completed", result });
    } catch (error) {
      if (!controller.signal.aborted) {
        setRun({ ...submitted, status: "failed", message: messageFor(error) });
      }
    } finally {
      inFlight.current = null;
    }
  }

  return (
    <>
      <section className="retrieval-card pipeline-card" aria-labelledby="pipeline-run-heading">
        <h3 id="pipeline-run-heading">Run a version</h3>
        {loading && !version && <p role="status">Loading versions…</p>}
        {error && <LoadError message={error} retry={retry} />}
        {!loading && !error && !version && (
          <p className="muted">
            Publish a version with an index in Configuration to run a question.
          </p>
        )}
        {version && (
          <form onSubmit={runVersion}>
            <fieldset className="retrieval-form" disabled={running || !!error}>
              <label className="retrieval-field">
                <span>Pipeline version</span>
                <select value={version.id} onChange={(event) => onSelect(event.target.value)}>
                  {eligible.map(({ id, version, createdAt }) => (
                    <option key={id} value={id}>
                      Version {version} · {new Date(createdAt).toLocaleString()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="retrieval-field">
                <span>Question</span>
                <textarea
                  required
                  rows={3}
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
        {running && (
          <p className="muted" role="status">
            Retrieving sources and generating an answer…
          </p>
        )}
        {current?.status === "failed" && (
          <p className="notice error" role="alert">
            {current.message}
          </p>
        )}
      </section>
      {current?.status === "completed" && (
        <>
          <section
            className="retrieval-card pipeline-card"
            aria-labelledby="pipeline-answer-heading"
          >
            <h3 id="pipeline-answer-heading">
              {current.result.generation.status === "answered" ? "Answer" : "Insufficient evidence"}
            </h3>
            <p className="muted">
              Version {version?.version} · {current.query}
            </p>
            <p className="playground-answer">{current.result.generation.answer}</p>
            <p className="muted">
              Run ID <code>{current.result.runId}</code>
            </p>
          </section>
          <PipelineRunRetrieval
            key={current.result.runId}
            path={`${versionsPath}/${encodeURIComponent(current.versionId)}/runs/${encodeURIComponent(current.result.runId)}`}
          />
        </>
      )}
    </>
  );
}

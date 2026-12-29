"use client";

import { useState } from "react";
import { jsonRequest, request } from "../knowledge-base/api";
import { useAction, useCollection } from "../knowledge-base/use-api";
import { Page } from "../shell/page-frame";
import { useProject } from "../shell/project-context";
import { useSelection } from "../shell/use-selection";
import { NameDialog } from "../ui/dialog";
import { Tabs } from "../ui/display";
import { Busy, EmptyState, LoadError } from "../ui/feedback";
import type { Pipeline, PipelineVersion } from "./types";
import { VersionForm } from "./version-form";
import { VersionHistory } from "./version-history";

type View = "versions" | "new";

export function PipelinePage() {
  const { project, apiPath, pagePath } = useProject();
  const pipelinesPath = apiPath + "/pipelines";
  const { collection, refresh } = useCollection<Pipeline>(pipelinesPath);
  const { selection, select } = useSelection();
  const [newPipeline, setNewPipeline] = useState<Pipeline>();
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<View>("versions");
  const action = useAction();
  const pipelines = collection?.items ?? [];
  const items =
    newPipeline && !pipelines.some(({ id }) => id === newPipeline.id)
      ? [newPipeline, ...pipelines]
      : pipelines;
  const selected = items.find(({ id }) => id === selection("pipeline")) ?? items[0];

  function openNewPipeline(pipeline: Pipeline) {
    setNewPipeline(pipeline);
    select({ pipeline: pipeline.id, version: "" });
    setView("versions");
    refresh();
  }

  function createPipeline(name: string) {
    void action.run("create", async () => {
      openNewPipeline(await request<Pipeline>(pipelinesPath, jsonRequest("POST", { name })));
      setCreating(false);
      return "Pipeline created.";
    });
  }

  return (
    <Page
      section="Pipelines"
      title={selected?.name ?? "Pipelines"}
      description="Published versions never change, so every run and experiment can be repeated."
      actions={
        <>
          {selected && (
            <select
              className="picker"
              aria-label="Pipeline"
              value={selected.id}
              onChange={(event) => {
                select({ pipeline: event.target.value, version: "" });
                setView("versions");
              }}
            >
              {items.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <button
            className={selected ? "button" : "button primary"}
            type="button"
            onClick={() => setCreating(true)}
          >
            New pipeline
          </button>
          {selected && (
            <button className="button primary" type="button" onClick={() => setView("new")}>
              New version
            </button>
          )}
        </>
      }
      tabs={
        selected && (
          <Tabs<View>
            label="Pipeline views"
            choices={[
              { id: "versions", label: "Versions" },
              { id: "new", label: "New version" },
            ]}
            value={view}
            onChange={setView}
          />
        )
      }
    >
      {!collection && <Busy>Loading pipelines…</Busy>}
      {collection?.error && <LoadError message={collection.error} retry={refresh} />}
      {collection && !collection.error && !selected && (
        <EmptyState
          title="Create a pipeline"
          action={
            <button className="button primary" type="button" onClick={() => setCreating(true)}>
              New pipeline
            </button>
          }
        >
          Add a pipeline to start configuring versions in {project.name}.
        </EmptyState>
      )}
      {selected && (
        <PipelineVersions
          key={selected.id}
          pipeline={selected}
          projectPath={apiPath}
          pagePath={pagePath}
          view={view}
          setView={setView}
          onDuplicated={openNewPipeline}
        />
      )}
      {creating && (
        <NameDialog
          title="New pipeline"
          label="Pipeline name"
          submit="Create pipeline"
          placeholder="Support assistant"
          pending={!!action.pending}
          onSave={createPipeline}
          onClose={() => setCreating(false)}
        />
      )}
    </Page>
  );
}

function PipelineVersions({
  pipeline,
  projectPath,
  pagePath,
  view,
  setView,
  onDuplicated,
}: {
  pipeline: Pipeline;
  projectPath: string;
  pagePath: string;
  view: View;
  setView: (view: View) => void;
  onDuplicated: (pipeline: Pipeline) => void;
}) {
  const versionsPath = projectPath + "/pipelines/" + encodeURIComponent(pipeline.id) + "/versions";
  const { collection, refresh } = useCollection<PipelineVersion>(versionsPath);
  const { selection, select } = useSelection();
  const [published, setPublished] = useState<PipelineVersion>();
  const [duplicating, setDuplicating] = useState<PipelineVersion>();
  const action = useAction();
  const loaded = collection?.items ?? [];
  const versions =
    published && !loaded.some(({ id }) => id === published.id) ? [published, ...loaded] : loaded;

  function duplicate(source: PipelineVersion, name: string) {
    void action.run("duplicate", async () => {
      const { pipeline: copy } = await request<{ pipeline: Pipeline }>(
        versionsPath + "/" + encodeURIComponent(source.id) + "/duplicate",
        jsonRequest("POST", { name }),
      );
      setDuplicating(undefined);
      onDuplicated(copy);
      return "Pipeline duplicated.";
    });
  }

  return (
    <>
      {view === "versions" && (
        <>
          {!collection && !versions.length && <Busy>Loading versions…</Busy>}
          {collection?.error && <LoadError message={collection.error} retry={refresh} />}
          {collection && !collection.error && versions.length === 0 && (
            <EmptyState
              title="No versions published yet"
              action={
                <button className="button primary" type="button" onClick={() => setView("new")}>
                  New version
                </button>
              }
            >
              Publish the first version to run questions and experiments.
            </EmptyState>
          )}
          {versions.length > 0 && (
            <VersionHistory
              versions={versions}
              selectedId={selection("version")}
              onSelect={(id) => select({ pipeline: pipeline.id, version: id })}
              projectPath={projectPath}
              playgroundHref={(versionId) =>
                `${pagePath}/playground?pipeline=${encodeURIComponent(pipeline.id)}&version=${encodeURIComponent(versionId)}`
              }
              onDuplicate={setDuplicating}
            />
          )}
        </>
      )}
      {/* Kept mounted so a draft survives a look at the published versions. */}
      <div hidden={view !== "new"}>
        <VersionForm
          projectPath={projectPath}
          pagePath={pagePath}
          versionsPath={versionsPath}
          nextVersion={collection ? (versions[0]?.version ?? 0) + 1 : undefined}
          onPublished={(version) => {
            setPublished(version);
            select({ pipeline: pipeline.id, version: version.id });
            setView("versions");
            refresh();
          }}
          onCancel={() => setView("versions")}
        />
      </div>
      {duplicating && (
        <NameDialog
          title={`Duplicate version ${duplicating.version}`}
          description="The new pipeline starts with a copy of this version."
          label="New pipeline name"
          submit="Duplicate pipeline"
          value={pipeline.name + " copy"}
          pending={!!action.pending}
          onSave={(name) => duplicate(duplicating, name)}
          onClose={() => setDuplicating(undefined)}
        />
      )}
    </>
  );
}

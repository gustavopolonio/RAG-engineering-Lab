export type RunSettings = { judgeModel: string; concurrency: number };

let queued: { experimentId: string; settings: RunSettings } | undefined;

/** Hands a run from the New experiment dialog to the page that shows its progress. */
export function queueRun(experimentId: string, settings: RunSettings) {
  queued = { experimentId, settings };
}

export function takeQueuedRun(experimentId: string) {
  if (queued?.experimentId !== experimentId) return undefined;
  const { settings } = queued;
  queued = undefined;
  return settings;
}

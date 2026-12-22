"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../ui/toast";
import { request } from "./api";

type Collection<T> = { items: T[]; error?: string };

export function useCollection<T>(path: string, eventsPath?: string) {
  const [collection, setCollection] = useState<Collection<T>>();
  const [revision, setRevision] = useState(eventsPath ? 0 : 1);
  const [updatesPaused, setUpdatesPaused] = useState(false);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!eventsPath) return;
    const url = eventsPath;
    let source: EventSource | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let reconnectDelay = 2000;

    function connect() {
      const stream = new EventSource(url);
      source = stream;
      stream.onopen = () => {
        reconnectDelay = 2000;
        setUpdatesPaused(false);
        refresh();
      };
      stream.addEventListener("documents-changed", refresh);
      stream.onerror = () => {
        setUpdatesPaused(true);
        // Load an initial snapshot even if the first connection fails.
        setRevision((value) => Math.max(value, 1));
        // EventSource handles transient disconnects. Retry a closed stream after a gateway error.
        if (stream.readyState === EventSource.CLOSED) {
          reconnectTimer = setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(reconnectDelay * 2, 15_000);
        }
      };
    }

    connect();
    return () => {
      clearTimeout(reconnectTimer);
      source?.close();
    };
  }, [eventsPath, refresh]);

  useEffect(() => {
    if (revision === 0) return;
    const controller = new AbortController();
    async function load() {
      try {
        const items = await request<T[]>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setCollection({ items });
      } catch (error) {
        if (!controller.signal.aborted) {
          setCollection((previous) => ({ items: previous?.items ?? [], error: messageFor(error) }));
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [path, revision]);

  return { collection, refresh, updatesPaused };
}

export function messageFor(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

type Resource<T> =
  { path: string; value: T; error?: never } | { path: string; error: string; value?: never };

export function useResource<T>(path: string) {
  const [result, setResult] = useState<Resource<T>>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => {
    setResult(undefined);
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void request<T>(path, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setResult({ path, value });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ path, error: messageFor(error) });
      });
    return () => controller.abort();
  }, [path, revision]);

  return { resource: result?.path === path ? result : undefined, refresh };
}

export function useAction() {
  const [pending, setPending] = useState<string>();
  const notify = useToast();
  const busy = useRef(false);

  async function run(action: string, execute: () => Promise<string>) {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    try {
      notify({ message: await execute(), error: false });
    } catch (error) {
      notify({ message: messageFor(error), error: true });
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  return { pending, run };
}

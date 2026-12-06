"use client";

import { useEffect, useRef, useState } from "react";
import { request } from "./api";

type Collection<T> = { items: T[]; error?: string };

export function useCollection<T>(path: string, poll = false) {
  const [collection, setCollection] = useState<Collection<T>>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const items = await request<T[]>(path, { signal: controller.signal });
        if (!controller.signal.aborted) setCollection({ items });
      } catch (error) {
        if (!controller.signal.aborted) {
          setCollection((previous) => ({ items: previous?.items ?? [], error: messageFor(error) }));
        }
      } finally {
        if (poll && !controller.signal.aborted) timer = setTimeout(load, 2000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, poll, revision]);

  return { collection, refresh: () => setRevision((value) => value + 1) };
}

export function messageFor(error: unknown) {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export function useAction() {
  const [pending, setPending] = useState<string>();
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>();
  const busy = useRef(false);

  async function run(action: string, execute: () => Promise<string>) {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    setFeedback(undefined);
    try {
      setFeedback({ message: await execute(), error: false });
    } catch (error) {
      setFeedback({ message: messageFor(error), error: true });
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  return { pending, feedback, run };
}

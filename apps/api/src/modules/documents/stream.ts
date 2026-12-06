import type { Response } from "express";
import { subscribeToDocumentChanges } from "./events.ts";

export function streamDocumentChanges(response: Response, knowledgeBaseId: string) {
  if (response.destroyed) return;

  response.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });

  function write(message: string) {
    if (!response.destroyed && !response.write(message)) response.destroy();
  }

  const unsubscribe = subscribeToDocumentChanges(knowledgeBaseId, () => {
    write("event: documents-changed\ndata: {}\n\n");
  });
  const heartbeat = setInterval(() => write(": heartbeat\n\n"), 15_000);
  response.once("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
  response.flushHeaders();
  write(": connected\n\n");
}

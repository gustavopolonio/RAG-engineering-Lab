const listeners = new Map<string, Set<() => void>>();

export function subscribeToDocumentChanges(knowledgeBaseId: string, notify: () => void) {
  const subscribers = listeners.get(knowledgeBaseId) ?? new Set<() => void>();
  listeners.set(knowledgeBaseId, subscribers);
  subscribers.add(notify);

  return () => {
    subscribers.delete(notify);
    if (subscribers.size === 0) listeners.delete(knowledgeBaseId);
  };
}

export function publishDocumentChange(knowledgeBaseId: string) {
  for (const notify of listeners.get(knowledgeBaseId) ?? []) notify();
}

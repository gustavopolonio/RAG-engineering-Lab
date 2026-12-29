const storageKey = "rag-lab:last-project";

export function readLastProject() {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function saveLastProject(id: string) {
  try {
    window.localStorage.setItem(storageKey, id);
  } catch {
    // The app still works when the browser blocks storage.
  }
}

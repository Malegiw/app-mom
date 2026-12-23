/**
 * Work that must not be cut short by loading a new version of the app: a recording, an import,
 * minutes being written. Each holds the page while it runs.
 */
const holds = new Set<symbol>();
const listeners = new Set<() => void>();

export function holdPage(): () => void {
  const token = Symbol("hold");
  holds.add(token);
  return () => {
    if (holds.delete(token) && holds.size === 0) listeners.forEach((listener) => listener());
  };
}

/** True when nothing is running and nobody is in the middle of typing something that is not saved yet. */
export const pageIsFree = (): boolean => holds.size === 0 && !document.querySelector("form, [data-editing]");

export function onRelease(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

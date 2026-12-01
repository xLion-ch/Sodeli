import type { FileProblem } from "../store/files";

/**
 * Files refused as they're added, in the editor (too large, or no room on the server), for the page to
 * say so (FileProblemAlert): BlockNote's own message, if any, doesn't say why.
 */
const listeners = new Set<(problem: FileProblem) => void>();

export function reportFileProblem(problem: FileProblem): void {
  for (const listener of listeners) listener(problem);
}

export function onFileProblem(listener: (problem: FileProblem) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

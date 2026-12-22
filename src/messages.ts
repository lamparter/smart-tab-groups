import type { Vector } from "./embedder.ts";

export interface SortRequest {
  type: "sort";
  windowId: number;
}

export interface SortResult {
  sorted: number;
  /** Why the language model could not help, if it was needed and failed. */
  problem?: string;
}

export type SortResponse = SortResult | { error: string };

/** Work that needs a page rather than a service worker. */
export type AiRequest =
  | { type: "embed"; texts: string[] }
  | { type: "place"; groups: NanoGroup[]; tabs: string[] }
  | { type: "name"; titles: string[] };

export interface NanoGroup {
  name: string;
  titles: string[];
}

export interface AiResults {
  embed: Vector[];
  /** For each tab, the index of its group, or null if none fits. */
  place: (number | null)[];
  name: string | null;
}

export type AiResponse<T> = { result: T } | { error: string };

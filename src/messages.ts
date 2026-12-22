export interface SortRequest {
  type: "sort";
  windowId: number;
}

export type SortResponse = { sorted: number } | { error: string };

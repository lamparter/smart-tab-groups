import type { Vector } from "./embedder.ts";
import { normalise } from "./pages.ts";

/** Tuned on real titles by test/accuracy.test.ts. */
const JOIN_SCORE = 0.33;
/** How far ahead of the runner-up the best group has to be. */
const JOIN_MARGIN = 0.1;
const CLUSTER_SCORE = 0.34;

export function similarity(a: Vector, b: Vector): number {
  return a.reduce((sum, value, index) => sum + value * b[index]!, 0);
}

export function centre(vectors: Vector[]): Vector {
  const sum = vectors[0]!.map((_, index) => vectors.reduce((total, vector) => total + vector[index]!, 0));
  const length = Math.hypot(...sum) || 1;
  return sum.map((value) => value / length);
}

/**
 * How well a page fits a group: its likeness to the group's average or to its
 * single closest page, whichever is better, so that dull pages such as
 * "Issues" do not hide the relevant ones.
 */
export function fit(vector: Vector, group: Vector[]): number {
  if (group.length === 0) return 0;
  return Math.max(...[centre(group), ...group].map((other) => similarity(vector, other)));
}

/** Finds the clearly closest option, or null if none is close enough. */
export function closest<T>(
  vector: Vector,
  options: { value: T; vectors: Vector[] }[],
  minimum = JOIN_SCORE,
): T | null {
  const ranked = options
    .filter(({ vectors }) => vectors.length > 0)
    .map(({ value, vectors }) => ({
      value,
      score: fit(vector, vectors),
    }))
    .sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (!best || best.score < minimum) return null;
  if (second && best.score - second.score < JOIN_MARGIN) return null;
  return best.value;
}

/** Repeatedly merges the two most alike clusters until none are alike enough. */
export function cluster(vectors: Vector[]): number[][] {
  const clusters = vectors.map((_, index) => [index]);
  const scores = vectors.map((a) => vectors.map((b) => similarity(a, b)));
  const average = (a: number[], b: number[]) =>
    a.reduce((sum, i) => sum + b.reduce((inner, j) => inner + scores[i]![j]!, 0), 0) / (a.length * b.length);

  for (;;) {
    let best = CLUSTER_SCORE;
    let pair: [number, number] | null = null;
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const score = average(clusters[i]!, clusters[j]!);
        if (score >= best) {
          best = score;
          pair = [i, j];
        }
      }
    }
    if (!pair) return clusters;
    clusters[pair[0]]!.push(...clusters.splice(pair[1], 1)[0]!);
  }
}

const DULL_WORDS = new Set(
  (
    "a an and are as at be best by can do does for free from get guide has have how i in into is it its my new " +
    "not of on online or our out page review reviews summary that the their this to top tutorial up use using " +
    "vs was we what when where which who why will with you your explained questions introduction"
  ).split(" "),
);

/** Names a cluster after the word or phrase that most of its titles share. */
export function nameCluster(titles: string[]): string {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const words = normalise(title).split(" ");
    const phrases = new Set<string>();
    words.forEach((word, index) => {
      const next = words[index + 1];
      const isDull = (text: string) => DULL_WORDS.has(text) || text.length < 3 || /^\d+$/.test(text);
      if (isDull(word)) return;
      phrases.add(word);
      if (next && !isDull(next)) phrases.add(`${word} ${next}`);
    });
    for (const phrase of phrases) counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  }
  const [best] = [...counts].sort(([a, x], [b, y]) => y - x || b.split(" ").length - a.split(" ").length);
  if (!best || best[1] < 2) {
    const shortest = [...titles].sort((a, b) => a.length - b.length)[0]!;
    return shortest.length > 24 ? `${shortest.slice(0, 23).trimEnd()}…` : shortest;
  }
  // Use the capitals from the titles, so "USB" and "iPhone" stay as they are.
  const pattern = new RegExp(best[0].split(" ").join("[^\\p{L}\\p{N}]*"), "iu");
  const original = titles.map((title) => pattern.exec(title)?.[0]).find(Boolean) ?? best[0];
  return original.charAt(0).toUpperCase() + original.slice(1);
}

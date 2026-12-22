import { TOPICS, type Topic } from "./topics.ts";

const SITE_SCORE = 6;
const KEYWORD_SCORE = 3;
const LOOSE_SITE_SCORE = 2;
const HINT_SCORE = 1;

/** A lone hint is not enough evidence to move someone's tab. */
const MINIMUM_SCORE = 2;

const SEARCH_PARAMETERS = ["q", "query", "search_query", "p"];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordMatcher(words: string[]): RegExp {
  // Longest first, so "maths" is not cut short by "math".
  const alternatives = [...words]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}])(${alternatives})(?:s|es)?(?![\\p{L}\\p{N}])`, "gu");
}

function countDistinct(text: string, matcher: RegExp): number {
  return new Set(Array.from(text.matchAll(matcher), (match) => match[1])).size;
}

const MATCHERS = TOPICS.map((topic) => ({
  topic,
  keywords: wordMatcher(topic.keywords),
  hints: wordMatcher(topic.hints),
}));

export function matchesSite(url: URL, rule: string): boolean {
  const slash = rule.indexOf("/");
  const host = slash === -1 ? rule : rule.slice(0, slash);
  const path = slash === -1 ? "" : rule.slice(slash);

  if (path && url.pathname !== path && !url.pathname.startsWith(`${path}/`)) return false;

  if (host.endsWith(".*")) {
    const name = escapeRegExp(host.slice(0, -2));
    return new RegExp(`(^|\\.)${name}\\.[a-z]{2,3}(\\.[a-z]{2})?$`).test(url.hostname);
  }
  // A rule with a port, such as "localhost:3000", only matches that port.
  const target = host.includes(":") ? url.host : url.hostname;
  return target === host || target.endsWith(`.${host}`);
}

/**
 * Picks the broad topic a page belongs to, or null when it is unclear.
 * Everything happens locally, using only the page's title and address.
 */
export function classify(page: { url?: string; title?: string }): Topic | null {
  if (!page.url || !URL.canParse(page.url)) return null;
  const url = new URL(page.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const searches = SEARCH_PARAMETERS.map((name) => url.searchParams.get(name) ?? "");
  const text = [page.title ?? "", ...searches].join(" \n ").toLowerCase().replaceAll("’", "'");

  let best: Topic | null = null;
  let bestScore = 0;
  let tied = false;

  for (const { topic, keywords, hints } of MATCHERS) {
    let score = countDistinct(text, keywords) * KEYWORD_SCORE + countDistinct(text, hints) * HINT_SCORE;
    if (topic.sites.some((rule) => matchesSite(url, rule))) score += SITE_SCORE;
    else if (topic.looseSites.some((rule) => matchesSite(url, rule))) score += LOOSE_SITE_SCORE;

    if (score > bestScore) {
      best = topic;
      bestScore = score;
      tied = false;
    } else if (score === bestScore) {
      tied = true;
    }
  }

  return bestScore >= MINIMUM_SCORE && !tied ? best : null;
}

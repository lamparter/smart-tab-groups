import { matchesSite } from "./classify.ts";

export interface Page {
  url?: string;
  title?: string;
}

export interface Project {
  key: string;
  /** The name as it appears in addresses and titles. */
  name: string;
  /** What the user renamed its group to. */
  title?: string;
}

/** A project the user described in the popup. */
export interface CustomProject extends Project {
  sites: string[];
  phrases: string[];
}

const SEARCH_PARAMETERS = ["q", "query", "search_query"];

export function parseUrl(page: Page): URL | null {
  if (!page.url || !URL.canParse(page.url)) return null;
  const url = new URL(page.url);
  return url.protocol === "http:" || url.protocol === "https:" ? url : null;
}

/** "Smart-Tab_Groups" and "smart tab groups" both become "smart tab groups". */
export function normalise(text: string): string {
  return text
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The part of a page's title that says what it is about. */
export function subjectOf(page: Page): string {
  const url = parseUrl(page);
  const search = SEARCH_PARAMETERS.map((name) => url?.searchParams.get(name)).find(Boolean);
  if (search) return search.slice(0, 200).toWellFormed();

  const host = (url?.hostname ?? "").replace(/[^a-z0-9]/g, "");
  const parts = (page.title ?? "")
    .replace(/^\(\d+\+?\)\s*/, "") // Unread counts, such as "(3) Inbox"
    .split(/\s+[-–—|·•:]\s+/)
    .filter((part) => part.trim());
  // Drop the site's own name, as in "Macbeth essay - Google Docs".
  const useful = parts.filter((part) => {
    const words = part.toLowerCase().split(/\s+/).map((word) => word.replace(/[^a-z0-9]/g, ""));
    const isSiteName = host.includes(words.join("")) || (words.length <= 2 && host.includes(words[0]!));
    return !words[0] || !isSiteName || words[0].length < 3;
  });
  const subject = (useful.length > 0 ? useful : parts).join(" - ");
  // "Issues" or "Settings" alone could be about anything, so say whose it is.
  const name = identifyProject(page)?.name;
  const isBare = name && !normalise(subject).includes(normalise(name));
  return (isBare ? `${name} - ${subject}` : subject).slice(0, 200).toWellFormed();
}

function project(name: string | undefined): Project | null {
  if (!name) return null;
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // Keep the name as it appears in the address.
  }
  const words = normalise(decoded);
  return words ? { key: `project:${words.replaceAll(" ", "-")}`, name: decoded.slice(0, 40) } : null;
}

const CODE_HOSTS = ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"];
/** First path segments on code hosts and Vercel that are not a person or team. */
const NOT_OWNERS = new Set([
  "about", "account", "apps", "blog", "changelog", "codespaces", "collections", "contact",
  "customers", "dashboard", "docs", "enterprise", "explore", "features", "groups", "guides", "help",
  "integrations", "issues", "login", "marketplace", "new", "notifications", "orgs", "pricing",
  "pulls", "search", "security", "settings", "signup", "solutions", "sponsors", "stars",
  "templates", "topics", "trending", "users",
]);

/** Works out the project from addresses that name one, such as a GitHub repository. */
export function identifyProject(page: Page): Project | null {
  const url = parseUrl(page);
  if (!url) return null;
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.split("/").filter(Boolean);
  const [first, second, third] = path;

  if (CODE_HOSTS.includes(host) || host === "vercel.com") {
    if (!first || NOT_OWNERS.has(first) || !second || second === "~") return null;
    return project(second.replace(/\.git$/, ""));
  }
  if (host === "raw.githubusercontent.com") return project(second);
  if (host.endsWith(".github.io")) return project(first ?? host.slice(0, -".github.io".length));
  if (host.endsWith(".vercel.app")) {
    // Preview addresses add a branch or a random ID, then the team.
    const name = host.slice(0, -".vercel.app".length);
    return project(name.replace(/-git-.*$/, "").replace(/-(?=[a-z]*\d)[a-z0-9]{9}-.*$/, ""));
  }
  if (host.endsWith(".netlify.app")) return project(host.slice(0, -".netlify.app".length).split("--").at(-1));
  if (host.endsWith(".pages.dev")) return project(host.split(".").at(-3));
  if (host === "app.netlify.com" && (first === "sites" || first === "projects")) return project(second);
  if (host === "console.firebase.google.com" && path.includes("project")) {
    return project(path[path.indexOf("project") + 1]);
  }
  if (host === "figma.com" && ["design", "file", "proto", "board", "slides"].includes(first ?? "")) return project(third);
  if (host === "trello.com" && first === "b") return project(third);
  if (host === "linear.app" && second === "project") return project(third?.replace(/-[0-9a-f]{12}$/, ""));
  if (host.endsWith(".atlassian.net")) {
    if (first === "browse") return project(second?.replace(/-\d+$/, ""));
    const index = path.indexOf("projects");
    if (index !== -1) return project(path[index + 1]);
  }
  return null;
}

/** A local server is a project too, but its address does not say which. */
export function identifyLocalServer(page: Page): Project | null {
  const url = parseUrl(page);
  if (!url || !/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(url.hostname)) return null;
  return project(`localhost:${url.port || "80"}`);
}

/** Project names too ordinary to look for in other pages' titles. */
const ORDINARY_NAMES = new Set([
  "admin", "android", "assets", "backend", "blog", "client", "code", "config", "design", "docker",
  "docs", "documentation", "dotfiles", "example", "examples", "frontend", "games", "google",
  "homework", "mobile", "notes", "portfolio", "projects", "python", "react", "sandbox", "school",
  "scripts", "server", "shared", "starter", "template", "tests", "tools", "untitled", "utils",
  "website",
]);

/** Whether a page's title names the project, as in "Fix smart-tab-groups build". */
export function mentions(page: Page, { name }: Project): boolean {
  const words = normalise(name);
  if (!words.includes(" ") && (words.length < 5 || ORDINARY_NAMES.has(words))) return false;
  const text = ` ${normalise(`${page.title ?? ""} ${subjectOf(page)}`)} `;
  return text.includes(` ${words} `) || text.includes(` ${words.replaceAll(" ", "")} `);
}

/** Reads the popup's project list: one per line, as "Name: clue, clue". */
export function parseCustomProjects(list: string): CustomProject[] {
  return list.split("\n").flatMap((line) => {
    const colon = line.indexOf(":");
    const name = (colon === -1 ? line : line.slice(0, colon)).trim();
    const words = normalise(name);
    if (!words) return [];
    const clues = (colon === -1 ? "" : line.slice(colon + 1))
      .split(",")
      .map((clue) => clue.trim().toLowerCase())
      .filter(Boolean);
    const isSite = (clue: string) => /^(https?:\/\/)?[^\s/]+(\.[^\s/]+|:\d+)(\/\S*)?$/.test(clue);
    return {
      key: `project:${words.replaceAll(" ", "-")}`,
      name,
      sites: clues.filter(isSite).map((clue) => clue.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")),
      phrases: [words, ...clues.filter((clue) => !isSite(clue)).map(normalise)].filter(Boolean),
    };
  });
}

export function matchesCustomProject(page: Page, { sites, phrases }: CustomProject): boolean {
  const url = parseUrl(page);
  if (!url) return false;
  const text = ` ${normalise(`${page.title ?? ""} ${subjectOf(page)}`)} `;
  return (
    sites.some((site) => matchesSite(url, site)) || phrases.some((phrase) => text.includes(` ${phrase} `))
  );
}

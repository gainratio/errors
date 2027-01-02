// README contract: a short README in plain English, enforced.
//
// The README is for someone who has never heard of this package and gives it a
// minute. It drifts when nobody checks it: it grows a section at a time, the
// tagline stops matching package.json, a pasted output goes stale, internal
// jargon creeps back in, a link dies. The detail lives in docs/, and the
// examples pasted there are run here too. String and regex checks only, on
// purpose: no markdown parser.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aiPack, corePack, defineErrorsWith } from "../src/index.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const README = readFileSync(join(ROOT, "README.md"), "utf8");
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  name: string;
  description: string;
};

const TITLE = "# @gainratio/errors";

/** Words a reader has to read, code not counted. The rest belongs in docs/. */
const MAX_PROSE_WORDS = 600;

/** The sections, in the order a reader meets them. */
const SECTIONS = [
  "## Try it",
  "## What else it can do",
  "## When to use it",
  "## What it does not do",
  "## Learn more",
];

/**
 * Internal vocabulary, hype, and the old template's headings. Matched as whole
 * words, case-insensitive, in prose only: code blocks and inline code are
 * stripped first, so the real command `pnpm gate` is still allowed.
 */
const BANNED = [
  "northstar",
  "seam",
  "lego",
  "trust envelope",
  "receipt",
  "fail-closed",
  "fails closed",
  "gate",
  "fleet",
  "portfolio",
  "production-ready",
  "robust",
  "blazing",
  "enterprise-grade",
  "seamless",
  "at a glance",
  "try it in 60 seconds",
  "below the fold",
];

const at = (needle: string): number => README.indexOf(needle);

/** Text of one `## ` section of a doc, up to its next `## ` heading. */
function section(heading: string, doc = README): string {
  const start = doc.indexOf(`${heading}\n`);
  if (start < 0) throw new Error(`no "${heading}" section`);
  const next = doc.indexOf("\n## ", start + heading.length);
  return doc.slice(start, next < 0 ? undefined : next);
}

/** README with fenced code blocks and inline code removed. */
function prose(): string {
  return README.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "");
}

/** How many words of the README a person reads: no code, badges, or URLs. */
function proseWords(): number {
  const text = README.replace(/^```[\s\S]*?^```/gm, "")
    .replace(/^\[!\[.*$/gm, "")
    .replace(/\]\([^)]*\)/g, "]");
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Every `](target)` link outside fenced code blocks. */
function linkTargets(): string[] {
  const text = README.replace(/^```[\s\S]*?^```/gm, "");
  return [...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map(
    (m) => m[1] as string,
  );
}

/** The contents of the first ```lang fenced block inside `text`. */
function fenced(text: string, lang: string): string {
  const found = text.match(
    new RegExp(`^\`\`\`${lang}\\n([\\s\\S]*?)^\`\`\``, "m"),
  );
  if (!found?.[1]) throw new Error(`no \`\`\`${lang} block found`);
  return found[1];
}

const isExternal = (target: string): boolean =>
  /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#");

describe("README contract", () => {
  it("opens with the name and a one-line tagline equal to the package description", () => {
    const lines = README.split("\n");
    expect(lines[0]).toBe(TITLE);
    expect(lines[1]).toBe("");
    expect(lines[2]).toBe(PKG.description);
    expect(PKG.description.length).toBeLessThanOrEqual(140);
  });

  it.each(["API", "ARCHITECTURE", "GETTING_STARTED"])(
    "docs/%s.md opens with the same sentence",
    (page) => {
      const text = readFileSync(join(ROOT, `docs/${page}.md`), "utf8");
      const opening = `**[${PKG.name}](../README.md)** · ${PKG.description}`;
      expect(text.split("\n")[2]).toBe(opening);
    },
  );

  it("is short enough to read in a couple of minutes", () => {
    expect(proseWords()).toBeLessThanOrEqual(MAX_PROSE_WORDS);
  });

  it("keeps at most three badges (CI, license, version)", () => {
    expect(README.split("[![").length - 1).toBeLessThanOrEqual(3);
  });

  it("has every section, in the agreed order", () => {
    const positions = SECTIONS.map((heading) => at(`${heading}\n`));
    for (const [i, heading] of SECTIONS.entries()) {
      expect(positions[i], heading).toBeGreaterThan(0);
    }
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("says who it is for, the problem, and the honest limits in plain words", () => {
    expect(README).toContain("JavaScript and TypeScript");
    const limits = section("## What it does not do");
    expect(limits).toMatch(/does not log, retry,\s+or report errors/);
    expect(limits).toMatch(/escape/i);
    expect(limits).toContain("Node");
  });

  it("links every doc under 'Learn more'", () => {
    const more = section("## Learn more");
    for (const doc of [
      "docs/API.md",
      "docs/ARCHITECTURE.md",
      "docs/GETTING_STARTED.md",
      "SECURITY.md",
      "CHANGELOG.md",
      "LICENSE",
    ]) {
      expect(more, doc).toContain(`](${doc})`);
    }
  });

  it("uses no internal jargon, hype, or old-template headings", () => {
    const text = prose().toLowerCase();
    const found = BANNED.filter((word) =>
      new RegExp(`(^|[^a-z-])${word}($|[^a-z-])`).test(text),
    );
    expect(found).toEqual([]);
  });

  it("resolves every relative link to a path in the repo", () => {
    const relative = linkTargets().filter((t) => !isExternal(t));
    expect(relative.length).toBeGreaterThan(0);
    const missing = relative.filter((target) => {
      const path = decodeURIComponent(target.split("#")[0] as string);
      return !existsSync(join(dirname(join(ROOT, "README.md")), path));
    });
    expect(missing).toEqual([]);
  });
});

/** Each doc section that quotes a runnable example and pastes its output. */
const RUNNABLE: ReadonlyArray<readonly [string, string, string]> = [
  ["README.md", "## Try it", "examples/try.mjs"],
  ["docs/API.md", "## Fit it to your app", "examples/your-app.mjs"],
  ["docs/API.md", "### Your own time limit", "examples/time-limit.mjs"],
  [
    "docs/API.md",
    "### OpenAI or Anthropic through plain `fetch`",
    "examples/plain-fetch.mjs",
  ],
  [
    "docs/API.md",
    "## Show errors in the user's language",
    "examples/languages.mjs",
  ],
  [
    "docs/API.md",
    "## Send it from an API (RFC 9457)",
    "examples/out-of-credits.mjs",
  ],
];

describe.each(RUNNABLE)(
  "%s '%s' shows real code and its real output",
  (doc, heading, file) => {
    const shown = () => section(heading, readFileSync(join(ROOT, doc), "utf8"));

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it(`quotes ${file} exactly`, () => {
      const code = fenced(shown(), "js");
      expect(code).toBe(readFileSync(join(ROOT, file), "utf8"));
    });

    it(`pastes exactly what ${file} prints`, async () => {
      const printed: string[] = [];
      vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
        printed.push(args.join(" "));
      });
      // vitest.config.ts aliases "@gainratio/errors" to src/ (and its locales/
      // files to this repo's locales/), so this runs the example against the
      // code in this commit.
      const example = pathToFileURL(join(ROOT, file)).href;
      await import(/* @vite-ignore */ example);
      expect(fenced(shown(), "text")).toBe(`${printed.join("\n")}\n`);
    });
  },
);

describe("what the README says you can pass to classify", () => {
  const errors = defineErrorsWith({}, corePack, aiPack);

  it("takes the response from fetch", () => {
    const response = new Response(null, { status: 402 });
    expect(errors.classify(response)).toBe("ai.provider.out_of_credits");
  });

  // The failures the README says 0.5.0 gets wrong.
  it.each([
    [
      "OpenAI's 429 for an account with no credit",
      { status: 429, type: "insufficient_quota" },
      "ai.provider.out_of_credits",
    ],
    [
      "Anthropic's 400 for an account with no credit",
      { status: 400, message: "Your credit balance is too low" },
      "ai.provider.out_of_credits",
    ],
    [
      "Node's words for a dropped connection",
      new TypeError("fetch failed"),
      "net.unreachable",
    ],
    [
      "a page that says timeout",
      { status: 404, message: "<script>setTimeout(reload)</script>" },
      "http.not_found",
    ],
    [
      "a fetch you cancelled yourself",
      new DOMException("This operation was aborted", "AbortError"),
      "request.cancelled",
    ],
    [
      "the Vercel AI library's error after three tries",
      { name: "AI_RetryError", lastError: { statusCode: 429 } },
      "http.rate_limited",
    ],
  ])("gets %s right", (_what, failure, rightCode) => {
    expect(errors.classify(failure)).toBe(rightCode);
  });

  it("says which version gets those wrong, and links the rules that fix it", () => {
    // The guide as it was before the lists knew these: the rules to copy, and the
    // function that takes a Vercel error apart for them.
    const oldGuide =
      "](https://github.com/gainratio/errors/blob/c9b8aca/docs/API.md";
    const rules = `${oldGuide}#fit-it-to-your-app)`;
    const helper = `[\`codeFor\`${oldGuide}#what-you-can-pass-to-classify)`;
    const alert = /alert on `http\.rate_limited`\s+or\s+`request\.timeout`/;
    const limits = section("## What it does not do");
    for (const named of [/0\.5\.0/, /OpenAI/, /Anthropic/, /Vercel/, /Node/]) {
      expect(limits).toMatch(named);
    }
    for (const text of [
      limits,
      readFileSync(join(ROOT, "docs/API.md"), "utf8"),
    ]) {
      expect(text).toContain(rules);
      expect(text).toContain(helper);
      expect(text).toMatch(alert);
    }
  });

  it.each(["README.md", "docs/API.md", "docs/ARCHITECTURE.md"])(
    '%s does not say "the next version", which is wrong once it is out',
    (doc) => {
      // npm shows the README that was packed with a version. It can't be fixed later.
      const text = readFileSync(join(ROOT, doc), "utf8");
      expect(text).not.toMatch(/next\s+version/i);
    },
  );
});

/** Every translation that ships, by the name a reader knows it by. */
const LANGUAGES = { es: "Spanish", pt: "Portuguese", hi: "Hindi" };

describe("the docs name every language that ships", () => {
  it("has a name here for each file in locales/", () => {
    const named = Object.keys(LANGUAGES).map((code) => `${code}.json`);
    expect(readdirSync(join(ROOT, "locales")).sort()).toEqual(named.sort());
  });

  it.each(["README.md", "docs/API.md", "docs/ARCHITECTURE.md"])(
    "%s names them all",
    (doc) => {
      const text = readFileSync(join(ROOT, doc), "utf8");
      const missing = Object.values(LANGUAGES).filter((n) => !text.includes(n));
      expect(missing).toEqual([]);
    },
  );
});

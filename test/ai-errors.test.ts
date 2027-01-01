// People copy the rules in docs/API.md, "Fit it to your app". This runs them on the
// errors today's AI libraries really throw (fixtures/ai-errors.jsonl, recorded by
// fixtures/record-ai-errors.mjs), so a rule that misses a library's words goes red.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";

const pathOf = (file: string) =>
  fileURLToPath(new URL(`../${file}`, import.meta.url));
const read = (file: string) => readFileSync(pathOf(file), "utf8");

const RIGHT_CODE = {
  "out of credit": "ai.provider.out_of_credits",
  "too many requests": "http.rate_limited",
  "server error": "http.server_error",
  "could not connect": "net.unreachable",
  dropped: "net.unreachable",
  "dropped halfway": "net.unreachable",
  "timed out": "request.timeout",
  cancelled: "request.cancelled",
} as const;

interface Recorded {
  readonly library: string;
  readonly happened: keyof typeof RIGHT_CODE;
  readonly error: unknown;
}

// The first line says which versions were recorded.
const RECORDED: Recorded[] = read("test/fixtures/ai-errors.jsonl")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => JSON.parse(line));

describe("the rules in the guide, on errors from today's AI libraries", () => {
  let classify: (error: unknown) => string;
  let codeForVercel: (error: unknown) => string;

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {}); // the example prints
    const load = (file: string) => import(pathToFileURL(pathOf(file)).href);
    classify = (await load("examples/your-app.mjs")).errors.classify;
    codeForVercel = (await load("examples/vercel-ai.mjs")).codeFor;
    vi.restoreAllMocks();
  });

  it("has recorded errors to check", () => {
    expect(RECORDED.length).toBeGreaterThan(30);
  });

  it.each(RECORDED)("$library: $happened", ({ library, happened, error }) => {
    const vercel = library.startsWith("ai,");
    // Vercel's library reports this one as an answer it could not read.
    const unreadable = vercel && happened === "dropped halfway";
    expect(vercel ? codeForVercel(error) : classify(error)).toBe(
      unreadable ? "internal.unknown" : RIGHT_CODE[happened],
    );
  });

  it("does not blame the connection when a server answered", () => {
    const failure = { status: 500, message: "Database connection error" };
    expect(classify(failure)).toBe("http.server_error");
  });

  it("shows the code for Vercel's library in the guide", () => {
    expect(read("docs/API.md")).toContain(read("examples/vercel-ai.mjs"));
  });
});

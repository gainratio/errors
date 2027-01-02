// The ready-made lists, with nothing added, on the errors today's AI libraries
// really throw (fixtures/ai-errors.jsonl, recorded by fixtures/record-ai-errors.mjs).
// A rule that misses a library's words goes red. New words need a new recording.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { aiPack, corePack, defineErrorsWith } from "../src/index.js";

/** The two ways to pass the lists, and the right code for each failure in each. */
const ORDERS = [
  {
    order: "corePack, aiPack",
    lists: [corePack, aiPack],
    rightCode: {
      "out of credit": "ai.provider.out_of_credits",
      "too many requests": "http.rate_limited",
      "server error": "http.server_error",
      "could not connect": "net.unreachable",
      dropped: "net.unreachable",
      "dropped halfway": "net.unreachable",
      "timed out": "request.timeout",
      cancelled: "request.cancelled",
      "something else": "internal.unknown",
    },
  },
  {
    order: "aiPack, corePack",
    lists: [aiPack, corePack],
    rightCode: {
      "out of credit": "ai.provider.out_of_credits",
      "too many requests": "ai.provider.rate_limited",
      "server error": "ai.provider.server_error",
      "could not connect": "net.unreachable",
      dropped: "net.unreachable",
      "dropped halfway": "net.unreachable",
      "timed out": "ai.request.timeout",
      cancelled: "ai.request.cancelled",
      "something else": "internal.unknown",
    },
  },
] as const;

interface Failure {
  readonly library: string;
  readonly happened: keyof (typeof ORDERS)[number]["rightCode"];
  readonly error: unknown;
}

// The first line says which versions were recorded.
const RECORDED: Failure[] = readFileSync(
  new URL("fixtures/ai-errors.jsonl", import.meta.url),
  "utf8",
)
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => JSON.parse(line));

/**
 * Written by hand: two more ways to be out of credit, then failures that share a
 * number or some words with another one.
 */
const NOT_RECORDED: Failure[] = [
  {
    library: "OpenAI, with only its newer code",
    happened: "out of credit",
    error: { status: 429, code: "credit_balance_exhausted" },
  },
  {
    library: "Vercel with OpenAI, and no second try",
    happened: "out of credit",
    error: { statusCode: 429, data: { error: { type: "insufficient_quota" } } },
  },
  {
    // Google uses OpenAI's out-of-credit sentence for its limits per minute.
    library: "Gemini, too many requests in a minute",
    happened: "too many requests",
    error: {
      status: 429,
      message:
        "You exceeded your current quota, please check your plan and billing details. Please retry in 11.7s.",
    },
  },
  {
    library: "Anthropic, a 400 about something else",
    happened: "something else",
    error: {
      status: 400,
      type: "invalid_request_error",
      message: "400 max_tokens: Field required",
    },
  },
  {
    library: "Vercel, a connection that took too long",
    happened: "timed out",
    error: {
      name: "AI_RetryError",
      message:
        "Failed after 3 attempts. Last error: AI_APICallError: Cannot connect to API: Connect Timeout Error (attempted address: 192.0.2.1:443, timeout: 10000ms)",
    },
  },
  {
    library: "a server that answered, then lost its own connection",
    happened: "server error",
    error: { status: 500, message: "fetch failed" },
  },
  {
    library: "a server that answered, then gave up",
    happened: "server error",
    error: { status: 500, message: "Request was aborted." },
  },
  ...[
    "Database connection error.",
    "Connection error in pool 3",
    "Connection to postgres failed",
    "Worker terminated",
    "Terminated by signal 9",
    "Your credit balance is too low",
  ].map((message) => ({
    library: `your own "${message}"`,
    happened: "something else" as const,
    error: new Error(message),
  })),
];

describe("the guide's example for plain fetch", () => {
  const noCredit = "Your credit balance is too low";
  const page = "<html>Bad gateway</html>";

  let codeFor: (response: Response) => Promise<string>;
  beforeAll(async () => {
    const quiet = vi.spyOn(console, "log").mockReturnValue(); // the example prints
    const file = new URL("../examples/plain-fetch.mjs", import.meta.url).href;
    ({ codeFor } = await import(/* @vite-ignore */ file));
    quiet.mockRestore();
  });

  it.each([
    ["no credit at OpenAI", 429, { error: { type: "insufficient_quota" } }],
    ["no credit at Anthropic", 400, { error: { message: noCredit } }],
  ])("knows %s", async (_what, status, answer) => {
    expect(await codeFor(Response.json(answer, { status }))).toBe(
      "ai.provider.out_of_credits",
    );
  });

  it.each([
    ["a web page", new Response(page, { status: 502 })],
    ["nothing", new Response(null, { status: 502 })],
    ["null", Response.json(null, { status: 502 })],
    ["an answer with no error in it", Response.json({}, { status: 502 })],
  ])("goes by the status when the answer is %s", async (_what, response) => {
    expect(await codeFor(response)).toBe("http.server_error");
  });
});

it("has recorded errors to check", () => {
  expect(RECORDED.length).toBeGreaterThan(30);
});

describe.each(ORDERS)("$order", ({ lists, rightCode }) => {
  const { classify } = defineErrorsWith({}, ...lists);

  it.each(RECORDED)("$library: $happened", ({ library, happened, error }) => {
    // Vercel's library reports this one as an answer it could not read.
    const unreadable =
      library.startsWith("ai,") && happened === "dropped halfway";
    expect(classify(error)).toBe(
      rightCode[unreadable ? "something else" : happened],
    );
  });

  it.each(NOT_RECORDED)("$library: $happened", ({ happened, error }) => {
    expect(classify(error)).toBe(rightCode[happened]);
  });

  it("tells a request you stopped from one that ran out of time", async () => {
    const limit = AbortSignal.timeout(0);
    await new Promise((stopped) => limit.addEventListener("abort", stopped));
    expect(classify(limit.reason)).toBe(rightCode["timed out"]);
    expect(classify(AbortSignal.abort().reason)).toBe(rightCode.cancelled);
  });

  it("lets a rule of your own claim any of them, even when it comes last", () => {
    const own = { "app.own": { category: "app", match: () => true } };
    const errors = defineErrorsWith({}, ...lists, own);
    for (const { error } of RECORDED) {
      expect(errors.classify(error)).toBe("app.own");
    }
  });
});

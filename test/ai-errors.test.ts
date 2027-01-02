// The ready-made lists, with nothing added, on the errors today's AI libraries
// really throw (fixtures/ai-errors.jsonl, recorded by fixtures/record-ai-errors.mjs).
// A rule that misses a library's words goes red. New words need a new recording.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  aiPack,
  corePack,
  defineErrorsWith,
  errorTextOf,
  httpStatusOf,
} from "../src/index.js";

/** The two ways to pass the lists, and the right code for each failure in each. */
const ORDERS = [
  {
    order: "corePack, aiPack",
    lists: [corePack, aiPack],
    rightCode: {
      "out of credit": "ai.provider.out_of_credits",
      "too many requests": "http.rate_limited",
      "server error": "http.server_error",
      "session ended": "http.unauthorized",
      "bad setting": "internal.unknown",
      "sign-in page": "http.unauthorized",
      "wrong address": "http.not_found",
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
      "session ended": "ai.provider.unauthorized",
      "bad setting": "internal.unknown",
      "sign-in page": "ai.provider.unauthorized",
      "wrong address": "ai.model.unavailable",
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
  readonly error: object;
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

/** Written by hand. Most share a number or some words with another failure. */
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
    library: "OpenAI, in the middle of a streamed answer",
    happened: "out of credit",
    error: { type: "insufficient_quota", code: "insufficient_quota" },
  },
  {
    library: "a limit per minute with quota in its code",
    happened: "too many requests",
    error: { status: 429, code: "quota_exceeded" },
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
  ...[
    ["a connection that took too long", "fetch failed", "CONNECT"],
    ["a server that never answered", "fetch failed", "HEADERS"],
    ["a server that stopped halfway", "terminated", "BODY"],
  ].map(([what, message, limit]) => ({
    library: `Node's own limit for ${what}`,
    happened: "timed out" as const,
    error: { message, cause: { code: `UND_ERR_${limit}_TIMEOUT` } },
  })),
  {
    library: "Node, with another cause",
    happened: "dropped",
    error: { message: "fetch failed", cause: { code: "UND_ERR_SOCKET" } },
  },
  {
    library: "RxJS, which gives the status 0 when no server answered",
    happened: "timed out",
    error: { name: "AjaxTimeoutError", status: 0, message: "ajax timeout" },
  },
  {
    library: "a time limit that stopped a good answer halfway",
    happened: "timed out",
    error: { status: 200, message: "Reading the answer timed out" },
  },
  {
    library: "a server that gave up waiting for the rest of the request",
    happened: "timed out",
    error: { status: 408 },
  },
  {
    library: "a gateway that gave up waiting for its server",
    happened: "server error",
    error: { status: 504, message: "Gateway Timeout" },
  },
  {
    library: "Vercel, a gateway that gave up, after three tries",
    happened: "server error",
    error: {
      name: "AI_RetryError",
      message:
        "Failed after 3 attempts. Last error: AI_APICallError: Gateway Timeout",
      lastError: { statusCode: 504, message: "Gateway Timeout" },
    },
  },
  {
    library: "http-errors, a 500 on a server that never answered",
    happened: "timed out",
    error: {
      status: 500,
      message: "fetch failed",
      cause: { code: "UND_ERR_HEADERS_TIMEOUT" },
    },
  },
  {
    library: "Anthropic, in the middle of a streamed answer",
    happened: "something else",
    error: { type: "overloaded_error", message: "Overloaded" },
  },
  {
    library: "a server that answered, then lost its own connection",
    happened: "server error",
    error: { status: 500, message: "fetch failed" },
  },
  {
    library: "a server that answered, but could not load its data",
    happened: "server error",
    error: { status: 500, message: "Failed to fetch data" },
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
    "Fetch failed: 404",
    "git fetch failed",
    "Request was aborted: sign in first",
    "Your refund request was aborted.",
    "Your credit balance is too low",
  ].map((message) => ({
    library: `your own "${message}"`,
    happened: "something else" as const,
    error: new Error(message),
  })),
];

const FAILED = [400, 401, 402, 403, 404, 408, 409, 422, 429, 500, 504, 529];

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

  // Every sentence a library uses when no server answered.
  const sentences = RECORDED.map(({ error }) => error)
    .filter((error) => httpStatusOf(error) === undefined)
    .map(errorTextOf);
  it.each(FAILED)("goes by a %i, whatever the error says", (status) => {
    const answers = sentences.map((message) => classify({ status, message }));
    expect(new Set(answers)).toEqual(new Set([classify({ status })]));
  });

  // Express's http-errors puts a 500 on any error that has no status.
  it.each(FAILED)(
    "goes by the name the browser gave, even with a %i",
    (status) => {
      const named = (name: string) => classify({ name, status });
      expect(named("TimeoutError")).toBe(rightCode["timed out"]);
      expect(named("AbortError")).toBe(rightCode.cancelled);
    },
  );

  it("knows each of them inside an error of your own, too", () => {
    for (const { error } of RECORDED) {
      const wrapped = new Error("Could not load", { cause: error });
      expect(classify(wrapped)).toBe(classify(error));
    }
  });

  it("lets a rule of your own claim any of them, even when it comes last", () => {
    const own = { "app.own": { category: "app", match: () => true } };
    const errors = defineErrorsWith({}, ...lists, own);
    for (const { error } of RECORDED) {
      expect(errors.classify(error)).toBe("app.own");
    }
  });
});

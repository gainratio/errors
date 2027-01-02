// classify() runs inside a catch block, on values nobody chose. Whatever it is
// given, it has to answer: no second error on top of the first, and no long wait.
import { describe, expect, it } from "vitest";
import {
  aiPack,
  corePack,
  defineErrorsWith,
  errorNameOf,
  errorTextOf,
  httpStatusOf,
} from "../src/index.js";

const { classify } = defineErrorsWith({}, corePack, aiPack);

describe("the HTTP status of a failure", () => {
  it("is read from status or statusCode, whichever is a number", () => {
    expect(httpStatusOf({ status: 404 })).toBe(404);
    expect(httpStatusOf({ statusCode: 404 })).toBe(404);
    expect(httpStatusOf({ status: "NOT_FOUND", statusCode: 404 })).toBe(404);
    expect(httpStatusOf({ status: "404" })).toBeUndefined();
  });

  it("is found inside an error that wraps the real one", () => {
    expect(httpStatusOf({ lastError: { statusCode: 429 } })).toBe(429);
  });

  it("is the failure's own when it has one", () => {
    expect(httpStatusOf({ status: 503, lastError: { status: 429 } })).toBe(503);
  });
});

describe("the name and text of a wrapped failure", () => {
  const wrapper = {
    name: "AI_RetryError",
    message: "Failed after 3 attempts. Last error: Slow down",
    lastError: { name: "AI_APICallError", message: "Slow down" },
  };

  it("stay the wrapper's own, so a rule that looks for them still works", () => {
    expect(errorNameOf(wrapper)).toBe(wrapper.name);
    expect(errorTextOf(wrapper)).toBe(wrapper.message);
  });
});

describe("strange input", () => {
  /** Throws whichever field you read. */
  const unreadable = new Proxy(
    {},
    {
      get() {
        throw new Error("do not read me");
      },
    },
  );
  const loop: Record<string, unknown> = {};
  loop.lastError = loop;

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["an empty string", ""],
    ["a number", 500],
    ["a symbol", Symbol("gone")],
    ["the class of an error", class TimeoutError extends Error {}],
    ["a list", [429]],
    ["an object with no prototype", Object.create(null)],
    ["an object that throws when read", unreadable],
    ["a wrapper around nothing", { lastError: null, data: null }],
    ["a wrapper around text", { lastError: "gone", data: "gone" }],
    ["a wrapper around an object that throws", { lastError: unreadable }],
    ["a failure caused by an object that throws", { cause: unreadable }],
    ["an answer with an empty error", { data: { error: null } }],
    ["a wrapper around itself", loop],
  ])("%s gets the general code", (_what, raw) => {
    expect(classify(raw)).toBe("internal.unknown");
  });

  it("one field that throws does not hide the others", () => {
    const halfReadable = Object.defineProperty({ status: 429 }, "message", {
      get() {
        throw new Error("do not read me");
      },
    });
    expect(classify(halfReadable)).toBe("http.rate_limited");
  });

  const HUGE = 400_000;
  const WAIT_MS = 1_000; // a good pattern needs a few ms, a bad one many seconds
  it.each([
    "connection to ",
    "cannot connect to ",
    ": fetch failed ",
    "request ",
    "timed ",
    "credit balance is ",
    "x",
  ])(
    "answers at once on huge text made of %j",
    { timeout: WAIT_MS },
    (words) => {
      const text = words.repeat(HUGE / words.length);
      const huge = { message: text, body: text };
      expect(classify(huge)).toBe("internal.unknown");
      expect(classify({ status: 400, ...huge })).toBe("internal.unknown");
      expect(classify(`connection to ${text}`)).toBe("internal.unknown");
    },
  );
});

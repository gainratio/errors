// Apps wrap errors: new Error("Could not load", { cause: error }). Nothing knows such an
// error by itself, so classify looks at the one underneath.
import { describe, expect, it } from "vitest";
import {
  aiPack,
  bundlePack,
  corePack,
  defineErrors,
  defineErrorsWith,
  starterPack,
} from "../src/index.js";

const errors = defineErrorsWith({}, corePack, aiPack, bundlePack);

/** An app's own error around another one, as many times as you like. */
const wrap = (error: unknown, times = 1): unknown =>
  times === 0
    ? error
    : new Error("Could not load", { cause: wrap(error, times - 1) });

describe("an error that nothing knows gets the code of the one underneath", () => {
  it.each([
    ["one of ours", errors.create("bundle.timeout"), "bundle.timeout"],
    ["a lost connection", new TypeError("fetch failed"), "net.unreachable"],
    ["an answer of a server", { status: 402 }, "ai.provider.out_of_credits"],
    ["a plain text", "The request timed out", "request.timeout"],
  ])("%s", (_, underneath, code) => {
    expect(errors.classify(wrap(underneath))).toBe(code);
  });

  it("also with starterPack", () => {
    expect(defineErrors(starterPack).classify(wrap({ status: 402 }))).toBe(
      "ai.provider.out_of_credits",
    );
  });

  it("or, if nothing knows that one either, of the one below it", () => {
    expect(errors.classify(wrap({ status: 429 }, 4))).toBe("http.rate_limited");
  });
});

describe("the outer error wins if it has a code", () => {
  it.each([
    ["its own", errors.create("config.invalid"), "config.invalid"],
    ["from a rule", { name: "TimeoutError" }, "request.timeout"],
    ["from its status", { status: 503 }, "http.server_error"],
    ["for a status that no list has", { status: 418 }, "internal.unknown"],
  ])("%s", (_, outer, code) => {
    const cause = errors.create("config.missing");
    expect(errors.classify(Object.assign(outer, { cause }))).toBe(code);
  });
});

describe("your own rules", () => {
  const { classify } = defineErrorsWith({}, corePack, {
    "shop.closed": {
      category: "shop",
      match: (raw) => (raw as Error).name === "ShopClosed", // crashes on null
    },
  });

  it("are asked about the outer error, then about the one underneath", () => {
    const closed = { name: "ShopClosed", cause: { status: 404 } };
    expect(classify(closed)).toBe("shop.closed");
    expect(classify(wrap(closed))).toBe("shop.closed");
  });

  it.each([undefined, null])("never get a cause of %s", (cause) => {
    expect(classify(new Error("boom", { cause }))).toBe("internal.unknown");
  });
});

it("your own fallback code comes last, after every cause", () => {
  const { classify } = defineErrorsWith(
    { fallbackCode: "shop.unknown" },
    {
      "shop.unknown": { category: "shop" },
      "shop.sold_out": { category: "shop", httpStatus: [409] },
    },
  );
  expect(classify(wrap({ status: 409 }, 2))).toBe("shop.sold_out");
  expect(classify(wrap(new Error("boom"), 2))).toBe("shop.unknown");
});

describe("looking underneath always comes to an end", () => {
  it("when two errors cause each other", () => {
    const first = new Error("first");
    first.cause = new Error("second", { cause: first });
    expect(errors.classify(first)).toBe("internal.unknown");
  });

  it("when the cause throws as soon as you read it", () => {
    const locked = Object.defineProperty(new Error("boom"), "cause", {
      get: () => {
        throw new Error("locked");
      },
    });
    expect(errors.classify(locked)).toBe("internal.unknown");
  });

  it("after ten errors", () => {
    expect(errors.classify(wrap({ status: 429 }, 9))).toBe("http.rate_limited");
    expect(errors.classify(wrap({ status: 429 }, 10))).toBe("internal.unknown");
  });
});

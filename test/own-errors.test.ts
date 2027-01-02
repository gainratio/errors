// An error this library made already says what went wrong. When classify meets it
// again, say in an outer catch block, it has to give the same code back.
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  aiPack,
  bundlePack,
  CanonicalError,
  corePack,
  defineErrors,
  defineErrorsWith,
  starterPack,
} from "../src/index.js";

const errors = defineErrorsWith({}, corePack, aiPack, bundlePack);
const frozen = defineErrors(starterPack);

describe("an error this library made keeps its code", () => {
  it.each([...errors.codes])("%s", (code) => {
    expect(errors.classify(errors.create(code))).toBe(code);
  });

  it.each([...frozen.codes])("%s, with starterPack", (code) => {
    expect(frozen.classify(frozen.create(code))).toBe(code);
  });

  it("whatever your own rules say", () => {
    const greedy = defineErrorsWith({}, corePack, {
      "app.anything": {
        category: "internal",
        priority: 100,
        match: () => true,
      },
    });
    expect(greedy.classify(new Error("boom"))).toBe("app.anything");
    expect(greedy.classify(greedy.create("config.missing"))).toBe(
      "config.missing",
    );
  });

  it("even if your server gave it a status for the answer", () => {
    const error = Object.assign(errors.create("config.missing"), {
      status: 404,
    });
    expect(errors.classify(error)).toBe("config.missing");
  });

  it("in a subclass with its own name and message", () => {
    class MissingKey extends CanonicalError {
      override name = "MissingKey";
      override message = "No Stripe key";
    }
    const error = new MissingKey("config.missing", "config");
    expect(errors.classify(error)).toBe("config.missing");
  });

  it("when another copy of the library made it", async () => {
    vi.resetModules();
    const copy = await import("../src/index.js");
    const error = new copy.CanonicalError("config.missing", "config");
    expect(error).not.toBeInstanceOf(CanonicalError);
    expect(errors.classify(error)).toBe("config.missing");
  });

  it("when another window made it", () => {
    const error: unknown = runInNewContext(
      `Object.assign(new Error(), { code: "config.missing", category: "config" })`,
    );
    expect(error).not.toBeInstanceOf(Error);
    expect(errors.classify(error)).toBe("config.missing");
  });

  it("after a trip through JSON", () => {
    const sent: unknown = JSON.parse(
      JSON.stringify(errors.create("config.missing")),
    );
    expect(errors.classify(sent)).toBe("config.missing");
  });
});

describe("any other error goes through the rules", () => {
  it("such as one of ours with a code that is not on your list", () => {
    const foreign = new CanonicalError("shop.sold_out", "provider");
    expect(errors.classify(foreign)).toBe("internal.unknown");
  });

  it("such as somebody else's that has one of your codes", () => {
    const theirs = { code: "config.missing", status: 404 };
    expect(errors.classify(theirs)).toBe("http.not_found");
  });
});

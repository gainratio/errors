import { describe, expect, it } from "vitest";
import { defineErrors } from "../src/index.js";

const errors = defineErrors({
  "api.multi": {
    category: "request",
    en: "The request was rejected.",
    httpStatus: [400, 422],
  },
  "api.one": {
    category: "request",
    en: "The request was rejected once.",
    httpStatus: [409],
  },
  "internal.unknown": {
    category: "internal",
    en: "Something went wrong.",
  },
});

describe("problemFor preserves the observed status", () => {
  it("uses the status that matched, not the first status the code registers", () => {
    expect(errors.problemFor({ status: 422 }, { field: "email" }).status).toBe(
      422,
    );
    expect(errors.problemFor({ status: 400 }).status).toBe(400);
  });

  it("still uses the single registered status for a one-status code", () => {
    expect(errors.problemFor({ status: 409 }).status).toBe(409);
  });

  it("omits status when the raw failure has none", () => {
    expect(errors.problemFor({ message: "boom" }).status).toBeUndefined();
  });

  it.each([
    { statusCode: 200 }, // the Vercel AI SDK, when the connection drops halfway
    { status: 200 },
    { status: 299 },
  ])("omits the status of %o, which means success", (failure) => {
    expect(errors.problemFor(failure).status).toBeUndefined();
  });

  it.each([199, 300])("keeps a %i", (status) => {
    expect(errors.problemFor({ status }).status).toBe(status);
  });

  it("uses the status of the error underneath, if that one gave the code", () => {
    const outer = new Error("Could not save", { cause: { status: 422 } });
    expect(errors.problemFor(outer)).toMatchObject({
      type: "api.multi",
      status: 422,
    });
  });

  it("leaves that status out if the outer error has a code of its own", () => {
    const cause = { status: 422 };
    const outer = Object.assign(errors.create("internal.unknown"), { cause });
    expect(errors.problemFor(outer).status).toBeUndefined();
  });

  it("lets the caller override the observed status", () => {
    expect(errors.problemFor({ status: 422 }, {}, { status: 502 }).status).toBe(
      502,
    );
  });

  it("keeps the classified code and its params", () => {
    const body = errors.problemFor({ status: 422 }, { field: "email" });
    expect(body.type).toBe("api.multi");
    expect(body.field).toBe("email");
  });

  it("keeps the code of an error this library made", () => {
    expect(errors.problemFor(errors.create("api.multi")).type).toBe(
      "api.multi",
    );
  });
});

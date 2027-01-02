// A wrong field in your list is refused when the app starts, and the message names the
// code and the field. Later it would crash classify or describe inside a catch block.
import { describe, expect, it } from "vitest";
import {
  type CatalogEntry,
  corePack,
  defineErrors,
  defineErrorsWith,
  InvalidCatalogEntryError,
} from "../src/index.js";

const CODE = "shop.closed";

/** A list with one entry, written the way plain JavaScript lets you. */
const listWith = (fields: object) => ({
  [CODE]: { category: "provider", ...fields } as CatalogEntry,
});

const STATUSES = "a list of whole-number HTTP statuses, like [408]";
const RANGE = "a lowest and a highest HTTP status, like [500, 599]";
const RULE = "a function, like (raw) => /timed out/.test(errorTextOf(raw))";
const NAMES = 'a list of names, like ["field"]';
const ORDER = "a number, like 10";
const sentence = () => "Closed for today.";

describe("a field with the wrong shape is refused", () => {
  it.each<[keyof CatalogEntry, unknown, string, string]>([
    ["httpStatus", [408, "409"], STATUSES, '[408,"409"]'],
    ["httpStatusRange", 500, RANGE, "500"],
    ["httpStatusRange", [500], RANGE, "[500]"],
    ["httpStatusRange", [500, 599, 600], RANGE, "[500,599,600]"],
    ["httpStatusRange", [599, 500], RANGE, "[599,500]"],
    ["httpStatusRange", ["500", 599], RANGE, '["500",599]'],
    ["httpStatusRange", [500, "599"], RANGE, '[500,"599"]'],
    ["match", /closed/i, RULE, "/closed/i"],
    ["match", "closed", RULE, '"closed"'],
    ["params", "sku", NAMES, '"sku"'],
    ["params", [1], NAMES, "[1]"],
    ["priority", "high", ORDER, '"high"'],
    ["priority", 1n, ORDER, "1"],
    ["priority", Number.NaN, ORDER, "NaN"],
    ["en", 5, 'text, like "Try again"', "5"],
    ["en", sentence, 'text, like "Try again"', String(sentence)],
    ["en", { es: "Hoy no" }, 'text, like "Try again"', "[object Object]"],
    ["i18nKey", 5, 'text, like "device.unsupported"', "5"],
    ["category", 5, 'text, like "network"', "5"],
    ["problemType", 5, 'text, like "https://example.com/sold-out"', "5"],
  ])("%s, when it is %o", (field, value, wanted, written) => {
    const list = listWith({ params: ["day"], [field]: value });
    const refusal = new InvalidCatalogEntryError(
      CODE,
      `${field} must be ${wanted}. Got ${written}.`,
    );
    expect(() => defineErrors(list, corePack)).toThrow(refusal);
    expect(() => defineErrorsWith({}, corePack, list)).toThrow(refusal);
  });
});

describe("a field with the right shape is not", () => {
  it("such as a range with no upper end, or with one status", () => {
    const open = defineErrors(listWith({ httpStatusRange: [400, Infinity] }));
    expect(open.classify({ status: 599 })).toBe(CODE);
    const single = defineErrors(listWith({ httpStatusRange: [418, 418] }));
    expect(single.classify({ status: 418 })).toBe(CODE);
  });

  it.each<keyof CatalogEntry>([
    "category",
    "params",
    "i18nKey",
    "problemType",
    "en",
    "httpStatus",
    "httpStatusRange",
    "match",
    "priority",
  ])("such as no %s, or an undefined or null one", (field) => {
    for (const fields of [{}, { [field]: undefined }, { [field]: null }]) {
      const errors = defineErrorsWith({}, corePack, listWith(fields));
      expect(errors.classify({ status: 418 })).toBe("internal.unknown");
      expect(errors.toProblemDetails(CODE)).toEqual({
        type: CODE,
        title: CODE,
      });
    }
  });
});

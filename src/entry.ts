import { InvalidCatalogEntryError } from "./canonical-error.js";
import type { CatalogEntry } from "./types.js";

/**
 * Read an optional member as an OWN property only. Catalog entries and
 * `ProblemOptions` are caller-supplied plain objects, so a plain `obj.key` read
 * would fall through to `Object.prototype` — and if anything else in the host
 * process pollutes it, an attacker's value would silently become a match rule,
 * a status, or a wire member. An absent own member is simply `undefined`, and so
 * is a `null`: it is not in the types, but plain JavaScript passes it.
 */
export function own<T extends object, K extends keyof T>(
  obj: T | null | undefined,
  key: K,
): T[K] | undefined {
  return obj !== undefined && obj !== null && Object.hasOwn(obj, key)
    ? (obj[key] ?? undefined)
    : undefined;
}

type Check = (value: unknown) => boolean;

/** What a field has to be: in words, for the message, and as a check. */
interface Shape {
  readonly wanted: string;
  readonly isRight: Check;
}

const isText: Check = (value) => typeof value === "string";

const textLike = (example: string): Shape => ({
  wanted: `text, like "${example}"`,
  isRight: isText,
});

const isListOf =
  (isItem: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(isItem);

/** Two numbers, lowest first. `[400, Infinity]` is fine: 400 and up. */
function isRange(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lowest, highest]: unknown[] = value;
  return (
    typeof lowest === "number" &&
    typeof highest === "number" &&
    lowest <= highest
  );
}

/** A new field of an entry does not compile until it has a line here. */
const SHAPES: Readonly<Record<keyof CatalogEntry, Shape>> = {
  category: textLike("network"),
  params: {
    wanted: 'a list of names, like ["field"]',
    isRight: isListOf(isText),
  },
  i18nKey: textLike("device.unsupported"),
  problemType: textLike("https://example.com/sold-out"),
  en: textLike("Try again"),
  httpStatus: {
    wanted: "a list of whole-number HTTP statuses, like [408]",
    isRight: isListOf(Number.isInteger),
  },
  httpStatusRange: {
    wanted: "a lowest and a highest HTTP status, like [500, 599]",
    isRight: isRange,
  },
  match: {
    wanted: "a function, like (raw) => /timed out/.test(errorTextOf(raw))",
    isRight: (value) => typeof value === "function",
  },
  priority: {
    wanted: "a number, like 10",
    // NaN is neither higher nor lower than a number, so it would mix up the order.
    isRight: (value) => typeof value === "number" && !Number.isNaN(value),
  },
};

/** Text and lists with their quotes and brackets, since those are often what is wrong. */
const written = (value: unknown): string =>
  typeof value === "string" || Array.isArray(value)
    ? JSON.stringify(value)
    : String(value);

/**
 * Refuse an entry with a wrong field, naming the code and the field. Later it
 * would crash `classify` or `describe` inside a catch block, or quietly give a
 * wrong answer.
 */
export function assertEntryShape(code: string, entry: CatalogEntry): void {
  for (const [field, { wanted, isRight }] of Object.entries(SHAPES)) {
    const value: unknown = own(entry, field as keyof CatalogEntry);
    if (value === undefined || isRight(value)) continue;
    throw new InvalidCatalogEntryError(
      code,
      `${field} must be ${wanted}. Got ${written(value)}.`,
    );
  }
}

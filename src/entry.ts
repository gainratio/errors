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

const isText: Check = (value) => typeof value === "string";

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

/** The fields that `classify` and `describe` work with, and what each has to be. */
const SHAPES: ReadonlyArray<
  readonly [field: keyof CatalogEntry, wanted: string, isRight: Check]
> = [
  [
    "httpStatus",
    "a list of whole-number HTTP statuses, like [408]",
    isListOf(Number.isInteger),
  ],
  [
    "httpStatusRange",
    "a lowest and a highest HTTP status, like [500, 599]",
    isRange,
  ],
  [
    "match",
    "a function, like (raw) => /timed out/.test(errorTextOf(raw))",
    (value) => typeof value === "function",
  ],
  ["params", 'a list of names, like ["field"]', isListOf(isText)],
  ["en", 'text, like "Try again."', isText],
];

/** A value as it was written. JSON has no way to write a pattern or a function. */
function written(value: unknown): string {
  const json = value instanceof RegExp ? undefined : JSON.stringify(value);
  return json ?? String(value);
}

/**
 * Refuse an entry with a wrong field, naming the code and the field. Later it
 * would crash `classify` or `describe` inside a catch block, or never match.
 */
export function assertEntryShape(code: string, entry: CatalogEntry): void {
  for (const [field, wanted, isRight] of SHAPES) {
    const value: unknown = own(entry, field);
    if (value === undefined || isRight(value)) continue;
    throw new InvalidCatalogEntryError(
      code,
      `${field} must be ${wanted}. Got ${written(value)}.`,
    );
  }
}

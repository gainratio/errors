/**
 * Duck-typing helpers for reading a raw failure of unknown shape. A raw failure
 * might be a thrown `Error`, a fetch `TypeError`, a provider response object, or
 * a plain string — so we probe defensively and never assume a class.
 *
 * `httpStatusOf`, `errorNameOf` and `errorTextOf` are public, so authors can
 * reuse them inside their own `match` rules.
 */

/**
 * One field of a value, or `undefined` if it has none. A field that throws when
 * read counts as none: `classify` runs inside a `catch` block, where a second
 * error would hide the first.
 */
function read(value: unknown, field: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    return (value as Record<string, unknown>)[field];
  } catch {
    return undefined;
  }
}

/**
 * The failure, then the one inside it. The Vercel AI SDK tries three times, then
 * throws a wrapper that keeps the real error in `lastError`.
 */
const withInner = (raw: unknown): readonly unknown[] => [
  raw,
  read(raw, "lastError"),
];

/**
 * `withCauses` stops after this many errors, because two can cause each other. The longest
 * chain the AI libraries throw has three. The Python mirror in edgeproc-core stops here too.
 */
const MAX_ERRORS = 10;

/** The failure, then its `cause`, then the cause of that one, and so on. */
export function* withCauses(raw: unknown): Generator<unknown> {
  let error = raw;
  for (let seen = 0; seen < MAX_ERRORS; seen++) {
    yield error;
    error = read(error, "cause");
    if (error === undefined || error === null) return;
  }
}

/** The numeric `status` or `statusCode` of a raw failure or the one inside it, or `undefined`. */
export function httpStatusOf(raw: unknown): number | undefined {
  return withInner(raw)
    .flatMap((error) => [read(error, "status"), read(error, "statusCode")])
    .find((status) => typeof status === "number");
}

/** The `.name` of a raw failure (e.g. "AbortError"), or `""`. */
export function errorNameOf(raw: unknown): string {
  const name = read(raw, "name");
  return typeof name === "string" ? name : "";
}

/** The searchable text of a raw failure — its `.message` and `.body` joined. */
export function errorTextOf(raw: unknown): string {
  if (typeof raw === "string") return raw;
  return [read(raw, "message"), read(raw, "body")]
    .filter((part) => typeof part === "string")
    .join(" ");
}

/**
 * The code of an error this library made, or `undefined`. It goes by the two fields
 * such an error has, `code` and `category`, and not by its class. So it also knows one
 * that a second copy of the library made.
 */
export function canonicalCodeOf(raw: unknown): string | undefined {
  const code = read(raw, "code");
  const isOurs =
    typeof code === "string" && typeof read(raw, "category") === "string";
  return isOurs ? code : undefined;
}

/** The `code` of whatever caused a failure, such as "UND_ERR_SOCKET". */
export function causeCodeOf(raw: unknown): unknown {
  return read(read(raw, "cause"), "code");
}

/**
 * The `type` and `code` an AI service gave for a failure, such as
 * "insufficient_quota". They sit on the error itself, or, in the Vercel AI SDK,
 * on its `data.error`.
 */
export function serviceReasonsOf(raw: unknown): readonly unknown[] {
  return withInner(raw)
    .flatMap((error) => [error, read(read(error, "data"), "error")])
    .flatMap((answer) => [read(answer, "type"), read(answer, "code")]);
}

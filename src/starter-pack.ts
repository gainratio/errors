import {
  causeCodeOf,
  errorNameOf,
  errorTextOf,
  httpStatusOf,
  serviceReasonsOf,
} from "./raw.js";
import type { Catalog } from "./types.js";

/** How Chrome, Safari and Firefox say that the connection failed. */
const BROWSER_NETWORK_TEXT = /failed to fetch|load failed|networkerror/i;

/**
 * How Node and the AI libraries say the same. An app may say "fetch failed: 404", or
 * "connection error" about its own database, so those count only where the libraries
 * put them: alone, first or last. Never use `.+` here: on a huge error text,
 * "connection to .+ failed" took seconds.
 */
const NODE_NETWORK_TEXT =
  /(^|: )fetch failed$|^terminated$|^connection error\.|^connection to \S+ failed: |cannot connect to API/i;

const TIMEOUT_TEXT = /timeout|timed out/i;

/** Node gives up on a silent server by itself. Only the cause of its error says so. */
const NODE_TIME_LIMITS: ReadonlySet<unknown> = new Set([
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** How the OpenAI and Anthropic libraries say that you stopped the request. */
const CANCELLED_TEXT = /(^|: )request was aborted\.$/i;

/** OpenAI sends these with a 429, the status it also uses for too many requests. */
const OUT_OF_CREDIT_REASONS: ReadonlySet<unknown> = new Set([
  "insufficient_quota",
  "credit_balance_exhausted",
]);

/** Anthropic sends a 400, as for any bad request, and only says it in words. */
const BAD_REQUEST = 400;
const OUT_OF_CREDIT_TEXT = /credit balance is too low/i;

/**
 * The priority of every `match` rule in `corePack` and `aiPack`, so a consumer's
 * own rules run first. Most of these look for words, which are last-resort
 * heuristics, not evidence. Without this, `{ ...corePack, ...ownCodes }` would
 * let one of them claim `"db timeout after 30s"` before `db.query.timeout` ever
 * ran.
 */
const AFTER_YOUR_RULES = -10;

/**
 * A server's 408, "Request Timeout". A range, because `toProblemDetails` would copy an
 * exact `httpStatus` into the JSON of every other time-out.
 */
const SERVER_TIMED_OUT = [408, 408] as const;

/** From this HTTP status on, the request failed. */
const FIRST_FAILED_STATUS = 400;

const hasFailedStatus = (raw: unknown): boolean =>
  (httpStatusOf(raw) ?? 0) >= FIRST_FAILED_STATUS;

/**
 * Words count only if no server said what went wrong. If one did, its status decides: a
 * 404 page that calls `setTimeout(` did not time out. The names and codes below always
 * count: the browser and Node set those, and a library may add a status later. Express's
 * `http-errors` puts a 500 on any error that has none.
 */
const says = (raw: unknown, words: RegExp): boolean =>
  !hasFailedStatus(raw) && words.test(errorTextOf(raw));

const isTimeoutFailure = (raw: unknown): boolean =>
  errorNameOf(raw) === "TimeoutError" ||
  NODE_TIME_LIMITS.has(causeCodeOf(raw)) ||
  says(raw, TIMEOUT_TEXT);

const isCancelledFailure = (raw: unknown): boolean =>
  errorNameOf(raw) === "AbortError" || says(raw, CANCELLED_TEXT);

/** A connection that took too long to open is a time-out, not a lost one. */
const isUnreachableFailure = (raw: unknown): boolean =>
  says(raw, BROWSER_NETWORK_TEXT) ||
  (!isTimeoutFailure(raw) && says(raw, NODE_NETWORK_TEXT));

const isOutOfCreditFailure = (raw: unknown): boolean =>
  serviceReasonsOf(raw).some((reason) => OUT_OF_CREDIT_REASONS.has(reason)) ||
  (httpStatusOf(raw) === BAD_REQUEST &&
    OUT_OF_CREDIT_TEXT.test(errorTextOf(raw)));

/**
 * The 18 original error codes (`ai.*`, `net.*`, `bundle.*`, `config.*`,
 * `internal`). It is an OPTIONAL starter pack, not a mandate: a site may
 * `defineErrors({ ...starterPack, ...ownCodes })` to avoid re-declaring the
 * common ones, then add its own.
 *
 * Three codes carry `match` rules for the failures that have no HTTP status: an
 * aborted/timed-out request, a fetch/network failure, and a pre-egress privacy
 * block.
 *
 * FROZEN. Three product repos vendor a byte-identical copy of this library and
 * build their catalogs by spreading individual entries out of this object, so
 * its codes, English, rules and rule order are a compatibility surface: changing
 * them would change three shipped UIs on the next re-vendor. So its time-out rule
 * still goes by the words when there is an HTTP status. It is also, honestly,
 * an AI/WASM catalog wearing a generic name — 14 of the 18 codes are `ai.*` or
 * `bundle.*`, three hardcode another app's "Settings → AI", and
 * `ai.privacy.violation` string-couples to `@gainratio/privacy-core`. New work
 * should reach for {@link corePack} / {@link aiPack} / {@link bundlePack}
 * instead and take only the halves it needs.
 */
export const starterPack = {
  "ai.config.no_key": {
    category: "config",
    params: [],
    en: "No AI provider key is set. Add your key in Settings → AI to turn on the optional AI features.",
  },
  "ai.provider.unauthorized": {
    category: "config",
    httpStatus: [401, 403],
    params: [],
    en: "Your AI provider key was rejected. Check the key in Settings → AI.",
  },
  "ai.provider.out_of_credits": {
    category: "provider",
    httpStatus: [402],
    params: ["creditsLeft", "creditsTotal", "currency"],
    en: "Your provider account is out of credits. Add credits and try again.",
  },
  "ai.provider.rate_limited": {
    category: "provider",
    httpStatus: [429],
    params: ["retryAfter"],
    en: "The AI provider is rate-limiting requests. Wait a moment and try again.",
  },
  "ai.provider.server_error": {
    category: "provider",
    httpStatus: [500, 502, 503, 504],
    params: [],
    en: "The AI provider had a server error. Try again shortly.",
  },
  "ai.model.unavailable": {
    category: "config",
    httpStatus: [404],
    params: ["model"],
    en: "The selected model isn't available. Pick another model in Settings → AI.",
  },
  "ai.request.timeout": {
    category: "timeout",
    params: [],
    en: "The AI request timed out. Try again.",
    match: (raw) =>
      ["AbortError", "TimeoutError"].includes(errorNameOf(raw)) ||
      TIMEOUT_TEXT.test(errorTextOf(raw)),
  },
  "ai.request.cancelled": {
    category: "internal",
    params: [],
    en: "The AI request was cancelled.",
  },
  "ai.privacy.violation": {
    category: "config",
    params: [],
    en: "The request was blocked to protect your private data before it left this device.",
    match: (raw) => errorNameOf(raw) === "PrivacyViolationError",
  },
  "net.unreachable": {
    category: "network",
    params: [],
    en: "Couldn't reach the server. Check your connection and try again.",
    match: (raw) =>
      httpStatusOf(raw) === undefined &&
      BROWSER_NETWORK_TEXT.test(errorTextOf(raw)),
  },
  "bundle.download_failed": {
    category: "network",
    params: [],
    en: "Couldn't download the data bundle. Check your connection and retry.",
  },
  "bundle.integrity_failed": {
    category: "integrity",
    params: ["chunk"],
    en: "A downloaded file failed its integrity check. Retry to re-fetch it.",
  },
  "bundle.quota_exceeded": {
    category: "device",
    params: ["requiredBytes", "availableBytes"],
    en: "Not enough free storage to load the data on this device. Free up space and retry, or use a desktop browser.",
  },
  "bundle.device_unsupported": {
    category: "device",
    params: ["reason"],
    en: "This device or browser can't run the local engine. Try a recent desktop browser.",
  },
  "bundle.timeout": {
    category: "timeout",
    params: [],
    en: "Loading the data timed out. Retry, or try on a desktop browser.",
  },
  "config.missing": {
    category: "config",
    params: ["field"],
    en: "A required setting is missing: {field}.",
  },
  "config.invalid": {
    category: "config",
    params: ["field"],
    en: "A setting is invalid: {field}.",
  },
  "internal.unknown": {
    category: "internal",
    params: [],
    en: "Something went wrong. Try again.",
  },
} as const satisfies Catalog;

/**
 * The domain-neutral half: the codes any app has, whatever it does. No AI
 * provider, no WASM bundle, no other app's settings screen in the English.
 *
 * This is the pack a stranger should start from:
 * `defineErrorsWith({}, { ...corePack, ...ownCodes })`.
 *
 * Four properties `starterPack` does not have:
 * - `http.server_error` claims the WHOLE 5xx range via `httpStatusRange`, so
 *   501 / 507 / 522 / 599 do not fall through to the fallback.
 * - its rules go by the words only if there is no error status, so a 404 page with
 *   "timeout" in it is still a 404.
 * - its `match` rules run after yours (`priority: AFTER_YOUR_RULES`), even when
 *   you spread this pack first.
 * - it knows Node's words for a lost connection, and it tells a request you
 *   cancelled from one that timed out.
 */
export const corePack = {
  "http.unauthorized": {
    category: "config",
    httpStatus: [401, 403],
    params: [],
    en: "You are not authorised to do that. Check your credentials and try again.",
  },
  "http.not_found": {
    category: "config",
    httpStatus: [404],
    params: ["resource"],
    en: "That was not found on the server.",
  },
  "http.rate_limited": {
    category: "provider",
    httpStatus: [429],
    params: ["retryAfter"],
    en: "Too many requests. Wait a moment and try again.",
  },
  "http.server_error": {
    category: "provider",
    httpStatus: [500],
    httpStatusRange: [500, 599],
    params: [],
    en: "The server had an error. Try again shortly.",
  },
  "net.unreachable": {
    category: "network",
    params: [],
    priority: AFTER_YOUR_RULES,
    en: "Couldn't reach the server. Check your connection and try again.",
    match: isUnreachableFailure,
  },
  "request.timeout": {
    category: "timeout",
    httpStatusRange: SERVER_TIMED_OUT,
    params: [],
    priority: AFTER_YOUR_RULES,
    en: "The request timed out. Try again.",
    match: isTimeoutFailure,
  },
  "request.cancelled": {
    category: "internal",
    params: [],
    priority: AFTER_YOUR_RULES,
    en: "The request was cancelled.",
    match: isCancelledFailure,
  },
  "config.missing": {
    category: "config",
    params: ["field"],
    en: "A required setting is missing: {field}.",
  },
  "config.invalid": {
    category: "config",
    params: ["field"],
    en: "A setting is invalid: {field}.",
  },
  "internal.unknown": {
    category: "internal",
    params: [],
    en: "Something went wrong. Try again.",
  },
} as const satisfies Catalog;

/**
 * The AI-provider half, named for what it actually is. Compose it only if your
 * app talks to an LLM provider: `defineErrors(corePack, aiPack)`.
 *
 * Differences from the same codes in `starterPack`: the English no longer names
 * another app's "Settings → AI" screen, `ai.provider.server_error` claims the
 * whole 5xx range, `ai.provider.out_of_credits` also knows how OpenAI (429) and
 * Anthropic (400) say it, `ai.request.timeout` and `ai.request.cancelled` have the
 * same rules as in `corePack`, and `ai.privacy.violation` ships NO `match` rule — the old one
 * string-matched `"PrivacyViolationError"`, coupling this catalog to
 * `@gainratio/privacy-core`. Attach your own predicate for whatever your egress
 * guard throws.
 */
export const aiPack = {
  "ai.config.no_key": {
    category: "config",
    params: [],
    en: "No AI provider key is set. Add a provider key in your settings to turn on the optional AI features.",
  },
  "ai.provider.unauthorized": {
    category: "config",
    httpStatus: [401, 403],
    params: [],
    en: "Your AI provider key was rejected. Check the key in your settings.",
  },
  "ai.provider.out_of_credits": {
    category: "provider",
    httpStatus: [402],
    params: ["creditsLeft", "creditsTotal", "currency"],
    priority: AFTER_YOUR_RULES,
    en: "Your provider account is out of credits. Add credits and try again.",
    match: isOutOfCreditFailure,
  },
  "ai.provider.rate_limited": {
    category: "provider",
    httpStatus: [429],
    params: ["retryAfter"],
    en: "The AI provider is rate-limiting requests. Wait a moment and try again.",
  },
  "ai.provider.server_error": {
    category: "provider",
    httpStatus: [500],
    httpStatusRange: [500, 599],
    params: [],
    en: "The AI provider had a server error. Try again shortly.",
  },
  "ai.model.unavailable": {
    category: "config",
    httpStatus: [404],
    params: ["model"],
    en: "The selected model isn't available. Choose a different one.",
  },
  "ai.request.timeout": {
    category: "timeout",
    httpStatusRange: SERVER_TIMED_OUT,
    params: [],
    priority: AFTER_YOUR_RULES,
    en: "The AI request timed out. Try again.",
    match: isTimeoutFailure,
  },
  "ai.request.cancelled": {
    category: "internal",
    params: [],
    priority: AFTER_YOUR_RULES,
    en: "The AI request was cancelled.",
    match: isCancelledFailure,
  },
  "ai.privacy.violation": {
    category: "config",
    params: [],
    en: "The request was blocked to protect your private data before it left this device.",
  },
} as const satisfies Catalog;

/**
 * The downloadable-artefact half: fetching, verifying and storing a data bundle
 * (a WASM engine, a model, a screening list) on the device. Compose it only if
 * your app ships one: `defineErrors(corePack, bundlePack)`.
 *
 * Same codes as `starterPack`'s `bundle.*`, with `bundle.device_unsupported`
 * reworded away from one app's "local engine".
 */
export const bundlePack = {
  "bundle.download_failed": {
    category: "network",
    params: [],
    en: "Couldn't download the data bundle. Check your connection and retry.",
  },
  "bundle.integrity_failed": {
    category: "integrity",
    params: ["chunk"],
    en: "A downloaded file failed its integrity check. Retry to re-fetch it.",
  },
  "bundle.quota_exceeded": {
    category: "device",
    params: ["requiredBytes", "availableBytes"],
    en: "Not enough free storage to load the data on this device. Free up space and retry, or use a desktop browser.",
  },
  "bundle.device_unsupported": {
    category: "device",
    params: ["reason"],
    en: "This device or browser doesn't support what this app needs. Try a recent desktop browser.",
  },
  "bundle.timeout": {
    category: "timeout",
    params: [],
    en: "Loading the data timed out. Retry, or try on a desktop browser.",
  },
} as const satisfies Catalog;

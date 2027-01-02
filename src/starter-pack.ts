import {
  errorNameOf,
  errorTextOf,
  httpStatusOf,
  serviceReasonsOf,
} from "./raw.js";
import type { Catalog } from "./types.js";

/** How Chrome, Safari and Firefox say that the connection failed. */
const BROWSER_NETWORK_TEXT = /failed to fetch|load failed|networkerror/i;

/**
 * How Node and the AI libraries say the same. An app may say "terminated" or
 * "connection error" about its own worker or database, so those count only where
 * the libraries put them: alone, or first. Never use `.+` here: on a huge error
 * text, "connection to .+ failed" took seconds.
 */
const NODE_NETWORK_TEXT =
  /fetch failed|^terminated$|^connection error\.|^connection to \S+ failed: |cannot connect to API/i;

const TIMEOUT_TEXT = /timeout|timed out/i;

/** How the OpenAI and Anthropic libraries say that you stopped the request. */
const CANCELLED_TEXT = /request was aborted/i;

/** OpenAI sends these with a 429, the status it also uses for too many requests. */
const OUT_OF_CREDIT_REASONS: ReadonlySet<unknown> = new Set([
  "insufficient_quota",
  "credit_balance_exhausted",
]);

/** Anthropic sends a 400 and only says it in words. */
const OUT_OF_CREDIT_TEXT = /credit balance is too low/i;

/**
 * The priority of every `match` rule in `corePack` and `aiPack`. Most of them
 * look for words, which are last-resort heuristics, not evidence, so they run
 * BEHIND every default-priority rule — including a consumer's own. Without this,
 * `{ ...corePack, ...ownCodes }` would let the broad rule claim
 * `"db timeout after 30s"` before `db.query.timeout` ever ran.
 */
const BROAD = -10;

/** True when no server answered: the failure has no HTTP status. */
const gotNoAnswer = (raw: unknown): boolean => httpStatusOf(raw) === undefined;

/** True for a request that ran out of time, however it was reported. */
const isTimeoutFailure = (raw: unknown): boolean =>
  errorNameOf(raw) === "TimeoutError" || TIMEOUT_TEXT.test(errorTextOf(raw));

/** True for a request the app stopped itself. */
const isCancelledFailure = (raw: unknown): boolean =>
  errorNameOf(raw) === "AbortError" ||
  (gotNoAnswer(raw) && CANCELLED_TEXT.test(errorTextOf(raw)));

/** True for a connection that failed in a browser. */
const isUnreachableInBrowser = (raw: unknown): boolean =>
  gotNoAnswer(raw) && BROWSER_NETWORK_TEXT.test(errorTextOf(raw));

/** True for a connection that failed, anywhere, unless it just took too long. */
const isUnreachableFailure = (raw: unknown): boolean =>
  isUnreachableInBrowser(raw) ||
  (gotNoAnswer(raw) &&
    !isTimeoutFailure(raw) &&
    NODE_NETWORK_TEXT.test(errorTextOf(raw)));

/** True when the account at the AI service has no credit left. */
const isOutOfCreditFailure = (raw: unknown): boolean =>
  serviceReasonsOf(raw).some((reason) => OUT_OF_CREDIT_REASONS.has(reason)) ||
  OUT_OF_CREDIT_TEXT.test(errorTextOf(raw));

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
 * its codes, English and rule order are a compatibility surface: changing them
 * would change three shipped UIs on the next re-vendor. It is also, honestly,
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
    match: (raw) => errorNameOf(raw) === "AbortError" || isTimeoutFailure(raw),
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
    match: isUnreachableInBrowser,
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
 * Three properties `starterPack` does not have:
 * - `http.server_error` claims the WHOLE 5xx range via `httpStatusRange`, so
 *   501 / 507 / 522 / 599 do not fall through to the fallback.
 * - its `match` rules declare themselves broad (`priority: BROAD`), so your own
 *   rules win even when you spread this pack first.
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
    priority: BROAD,
    en: "Couldn't reach the server. Check your connection and try again.",
    match: isUnreachableFailure,
  },
  "request.timeout": {
    category: "timeout",
    params: [],
    priority: BROAD,
    en: "The request timed out. Try again.",
    match: isTimeoutFailure,
  },
  "request.cancelled": {
    category: "internal",
    params: [],
    priority: BROAD,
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
 * Anthropic (400) say it, `ai.request.cancelled` has the same rule as in
 * `corePack`, and `ai.privacy.violation` ships NO `match` rule — the old one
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
    priority: BROAD,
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
    params: [],
    priority: BROAD,
    en: "The AI request timed out. Try again.",
    match: isTimeoutFailure,
  },
  "ai.request.cancelled": {
    category: "internal",
    params: [],
    priority: BROAD,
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

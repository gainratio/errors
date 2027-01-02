/**
 * The public type surface for @gainratio/errors.
 *
 * A canonical error is `{ code, params, category }` and serializes to the
 * RFC 9457 Problem Details shape on the wire. The catalog entry for a code is
 * the typed contract for that error's params.
 */

// Type-only (erased) import to type `Registry.create`'s return value.
import type { CanonicalError } from "./canonical-error.js";

/** A stable, namespaced error identity, e.g. `ai.provider.out_of_credits`. */
export type ErrorCode = string;

/**
 * The seven categories this library ships with. They are suggestions, not a
 * closed set — see {@link Category}.
 */
export type KnownCategory =
  | "provider"
  | "config"
  | "network"
  | "timeout"
  | "device"
  | "integrity"
  | "internal";

/**
 * How a failure should be treated by UI + telemetry: retry vs. "open Settings"
 * vs. "free up space", etc.
 *
 * Open by design. The {@link KnownCategory} members are documented suggestions
 * and still autocomplete in an editor, but any string is valid so a consumer can
 * add `auth`, `validation` or `billing` without patching this library. The
 * `Record<never, never>` intersection is the idiom that keeps the literal
 * suggestions visible instead of collapsing the union to plain `string`.
 */
export type Category = KnownCategory | (string & Record<never, never>);

/** A value that may be interpolated into an error description. */
export type ParamValue = string | number;

/** A bag of interpolation values, keyed by param name. */
export type Params = Readonly<Record<string, ParamValue>>;

/**
 * A consumer-provided i18next-style translate function. Deliberately minimal so
 * i18next stays an OPTIONAL peer dependency: we call `t("errors.<code>", values)`
 * and rely on i18next's contract of returning the key verbatim when it is
 * missing, which is our signal to fall back to the catalog default English.
 */
export type TFunction = (
  key: string,
  params?: Record<string, ParamValue>,
) => string;

/**
 * What `describe` accepts as its third argument: any `t(key, params)`. It is
 * wider than {@link TFunction} (every `TFunction` fits), so i18next's own `t`
 * and `getFixedT(lng)` can be passed as-is, without a wrapper or a cast, even
 * under `exactOptionalPropertyTypes`. `describe` always passes `params`: each value
 * the code declares, with `…` for one that is missing.
 */
export type Translator = (
  key: string,
  params: Record<string, ParamValue>,
) => string;

/** A predicate that inspects a raw failure and claims it for a code. */
export type MatchRule = (raw: unknown) => boolean;

/** One code's typed contract: its category, allowed params, and match rules. */
export interface CatalogEntry {
  /** UI/telemetry treatment bucket. */
  readonly category: Category;
  /**
   * The values this code's sentence may use. Your translation function gets these,
   * the ones the English uses, `count` and `context`, and no others.
   */
  readonly params?: readonly string[];
  /**
   * Override the i18n key (defaults to `errors.<code>`). A namespaced key such
   * as `"errors:device.unsupported"` assumes i18next's default `:` separator.
   */
  readonly i18nKey?: string;
  /** HTTP statuses that `classify` maps to this code. */
  readonly httpStatus?: readonly number[];
  /**
   * An inclusive `[min, max]` HTTP status range claimed by this code, e.g.
   * `[500, 599]` for "any server error". Consulted only after the exact
   * `httpStatus` table, so a code that names a specific status still wins.
   */
  readonly httpStatusRange?: readonly [number, number];
  /** Problem Details `type` URI (defaults to the code itself). */
  readonly problemType?: string;
  /** Default English — the fallback when i18n has no localized string. */
  readonly en?: string;
  /** A custom `classify` predicate; wins over `httpStatus`. */
  readonly match?: MatchRule;
  /**
   * Order among `match` predicates: higher runs first. Defaults to `0`, which
   * is plain registration order.
   *
   * This is the escape hatch from the `{ ...starterPack, ...ownCodes }` trap: a
   * spread puts the starter pack's broad rules FIRST, so a broad
   * `/timeout|timed out/i` rule claims `"db timeout after 30s"` before your own
   * `db.query.timeout` rule ever runs. Give your rule `priority: 10` (or mark a
   * deliberately broad rule negative, as `corePack` does) and the specific one
   * wins.
   */
  readonly priority?: number;
}

/** A map of code -> entry. Each site declares and owns its own. */
export type Catalog = Readonly<Record<string, CatalogEntry>>;

/** Registry-wide settings, passed to `defineErrorsWith`. */
export interface RegistryOptions {
  /**
   * The code `classify` returns when nothing else claims the raw failure.
   * Defaults to `internal.unknown`. `defineErrorsWith` requires it to be a code
   * your catalog actually registers — a fallback that is not in your own
   * registry is a configuration error, and it is cheaper to catch here than to
   * discover as `{"type":"internal.unknown"}` on the wire.
   */
  readonly fallbackCode?: ErrorCode;
}

/** The param names declared by an entry, as a string-literal union. */
type ParamNamesOf<E> = E extends { readonly params: readonly (infer P)[] }
  ? P extends string
    ? P
    : never
  : never;

/**
 * The typed params object for code `K` in catalog `C`: only the params the
 * entry declared, each optional (a missing one shows as `…`). Codes with no
 * declared params accept any/none.
 */
export type ParamsFor<C extends Catalog, K extends keyof C> = [
  ParamNamesOf<C[K]>,
] extends [never]
  ? Params | undefined
  : Partial<Record<ParamNamesOf<C[K]>, ParamValue>>;

/** RFC 9457 Problem Details. Extension members are spread in as `params`. */
export interface ProblemDetails {
  /** A URI (or the code) identifying the problem type. */
  type: string;
  /** A short, human-readable summary. */
  title: string;
  /** The HTTP status code, when known. */
  status?: number;
  /** A URI reference identifying the specific occurrence. */
  instance?: string;
  /** A human-readable explanation specific to this occurrence. */
  detail?: string;
  /**
   * Extension members: every own, enumerable param whose value is a string or
   * a finite number, except the reserved `type`, `title`, `status`, `detail`,
   * and `instance` and the unsafe names `toJSON`, `__proto__`, `constructor`,
   * and `prototype`, which params can never supply. These are public — they go
   * on the wire verbatim, so never pass secrets as params.
   */
  [member: string]: ParamValue | undefined;
}

/** Options for {@link Registry.toProblemDetails}. */
export interface ProblemOptions {
  readonly status?: number;
  readonly title?: string;
  readonly instance?: string;
}

/**
 * A per-app error registry: the one place a site classifies raw failures into
 * its codes, describes them via its own i18n, and serializes them for the wire.
 */
export interface Registry<C extends Catalog = Catalog> {
  /** Every registered code, in registration order. */
  readonly codes: readonly string[];
  /** Whether a code is registered (own entries only). */
  has(code: string): boolean;
  /** The entry for a code, or `undefined` — never an inherited `Object.prototype` member. */
  get(code: string): CatalogEntry | undefined;
  /**
   * Turn a raw transport/LLM failure into a code (this registry's fallback). If
   * nothing gives the failure itself a code, its `cause` is asked, and so on.
   */
  classify(raw: unknown): ErrorCode;

  /** Classify a raw failure AND serialize it, preserving the observed HTTP
   * status when the matched code registers more than one (`httpStatus: [400,
   * 422]`). A 2xx is left out, because it would call the failure a success.
   * `options.status` still wins. */
  problemFor(
    raw: unknown,
    params?: Params,
    options?: ProblemOptions,
  ): ProblemDetails;

  /**
   * Resolve the human text for a code via i18n, falling back to English. Without a
   * code, it is the text of the fallback code.
   */
  describe<K extends keyof C & string>(
    code: K,
    params?: ParamsFor<C, K>,
    t?: Translator,
  ): string;
  describe(code: ErrorCode, params?: Params, t?: Translator): string;

  /**
   * Serialize a code to the RFC 9457 Problem Details shape. Params become
   * public extension members, except the reserved `type`, `title`, `status`,
   * `detail`, and `instance`, the unsafe names `toJSON`, `__proto__`,
   * `constructor`, and `prototype`, and any value that is not a string or a
   * finite number, which are all dropped from the body.
   */
  toProblemDetails<K extends keyof C & string>(
    code: K,
    params?: ParamsFor<C, K>,
    options?: ProblemOptions,
  ): ProblemDetails;
  toProblemDetails(
    code: ErrorCode,
    params?: Params,
    options?: ProblemOptions,
  ): ProblemDetails;

  /** Construct a {@link CanonicalError}, looking the category up from the catalog. */
  create<K extends keyof C & string>(
    code: K,
    params?: ParamsFor<C, K>,
  ): CanonicalError;
  create(code: ErrorCode, params?: Params): CanonicalError;
}

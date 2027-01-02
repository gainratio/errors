import { own } from "./entry.js";
import type {
  CatalogEntry,
  ErrorCode,
  Params,
  ParamValue,
  Translator,
} from "./types.js";

type Values = Record<string, ParamValue>;

/** A value in an English sentence, such as `{field}`. */
const PLACEHOLDER = /\{(\w+)\}/g;

/** i18next leaves `{{name}}` in its text for a value it did not get. */
const UNFILLED = /\{\{[^{}]*\}\}/g;

/** What a person sees in place of a value that nobody gave. */
const GAP = "…";

/** A gap that ends the sentence, and the colon before it. A full stop after it stays. */
const GAP_AT_END = /\s?: …(?=\p{P}?$)/u;

/** The names a code declares: those in its `params`, and those in its English sentence. */
function valueNames(entry: CatalogEntry | undefined): string[] {
  const inEnglish = (own(entry, "en") ?? "").matchAll(PLACEHOLDER);
  return [
    ...(own(entry, "params") ?? []),
    ...Array.from(inEnglish, ([, name]) => name as string),
  ];
}

/**
 * A value for each name the code declares, and nothing else. i18next looks for its
 * own settings among the values, so a stray `lng` would switch the language, and a
 * stray `defaultValue` would replace the sentence.
 */
function valuesFor(entry: CatalogEntry | undefined, params?: Params): Values {
  return Object.fromEntries(
    valueNames(entry).map((name) => [name, own(params, name) ?? GAP]),
  );
}

/** A gap for each unfilled value, unless the braces may come from a value we did give. */
function withGaps(text: string, values: Values): string {
  const hasBraces = Object.values(values).some(
    (value) => typeof value === "string" && value.includes("{{"),
  );
  return hasBraces ? text : text.replace(UNFILLED, GAP);
}

/** The translator's text, or `undefined` if it has none for this key. */
function translated(
  key: string,
  values: Values,
  t?: Translator,
): string | undefined {
  const text: unknown = t ? t(key, values) : undefined;
  // i18next answers a miss with the key itself, and for a namespaced key
  // ("errors:device.unsupported") with the key WITHOUT its namespace. Both are
  // misses: the English is better than a raw key on screen. A translation whose
  // text is exactly that bare key counts as a miss too.
  const bare = key.slice(key.indexOf(":") + 1);
  const isMiss = typeof text !== "string" || text === key || text === bare;
  return isMiss ? undefined : withGaps(text, values);
}

/** The English sentence with its values, or `undefined` if the code has none. */
function english(
  entry: CatalogEntry | undefined,
  values: Values,
): string | undefined {
  return own(entry, "en")?.replace(PLACEHOLDER, (_, name: string) =>
    String(values[name]),
  );
}

/** "A setting is missing: …." says no more than "A setting is missing." */
function withoutGapAtEnd(sentence: string, values: Values): string {
  const hasGap = Object.values(values).includes(GAP);
  return hasGap ? sentence.replace(GAP_AT_END, "") : sentence;
}

/** The sentence for a code: translated, or else in English, or else the code itself. */
export function sentenceFor(
  code: ErrorCode,
  entry: CatalogEntry | undefined,
  params?: Params,
  t?: Translator,
): string {
  const values = valuesFor(entry, params);
  const key = own(entry, "i18nKey") ?? `errors.${code}`;
  const sentence = translated(key, values, t) ?? english(entry, values) ?? code;
  return withoutGapAtEnd(sentence, values);
}

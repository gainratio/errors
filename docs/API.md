# API guide

This page shows how to do each thing the library can do, with code you can copy:
add your own errors, show messages in another language, send an error from a
server, or throw one yourself. New here? Try the example in the
[README](../README.md) first. To see how it picks a code, read
[Architecture](ARCHITECTURE.md). The examples match v0.5.0, <!-- x-release-please-version -->
the current version on npm.

## The smallest loop

```ts
import { corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith({}, corePack);

// A raw failure from anywhere: fetch, an SDK, a thrown DOMException.
const code = errors.classify({ status: 429, message: "Slow down" });

console.log(code); // "http.rate_limited"
console.log(errors.describe(code)); // "Too many requests. Wait a moment and try again."
```

For the full loop (register, classify, show it in two languages, send it as
JSON), clone the repo and run `pnpm demo`. It builds the package and runs
[`examples/quickstart.mjs`](../examples/quickstart.mjs).

## Which list of codes to start from

Four ready-made lists come with the package. In the code they are called packs.
You can use one, combine several, or write every code yourself.

| List          | Codes | Use it when                                                                             |
| ------------- | ----- | --------------------------------------------------------------------------------------- |
| `corePack`    | 10    | Almost always. Everyday codes for HTTP errors, network drops, timeouts, and bad config. |
| `aiPack`      | 9     | Your app calls an AI model provider: no key, bad key, out of credits, rate limited.     |
| `bundlePack`  | 5     | Your app downloads and checks a file on the device, such as a model or a data set.      |
| `starterPack` | 18    | Only for the older apps that already use it. It is frozen. New code uses `corePack`.    |

When you combine lists, every code from every list is registered. If two lists
define the same code, you get a `DuplicateCodeError` when the app starts, so
neither one wins silently.

Order matters when two lists know the same failure. The list you pass first wins.
With `defineErrorsWith({}, corePack, aiPack)`, a 429 becomes `http.rate_limited` and a
time-out becomes `request.timeout`. Only the 402 is left for `aiPack`. If a registry
handles nothing but calls to an AI provider, put `aiPack` first. Then they become
`ai.provider.rate_limited` and `ai.request.timeout`.
[Architecture](ARCHITECTURE.md#what-each-pack-classifies) lists everything the two share.

## Add your own codes

```ts
import { corePack, defineErrorsWith } from "@gainratio/errors";

// Start from the 10 everyday codes and add your own on top.
export const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    "shop.out_of_stock": {
      category: "provider",
      params: ["sku"], // the typed contract for this code's params
      en: "Sorry, {sku} is sold out.",
    },
  },
);

errors.describe("shop.out_of_stock", { sku: "MUG-12" });
// "Sorry, MUG-12 is sold out."
```

Pass packs as separate arguments (`defineErrorsWith({}, corePack, aiPack)`) to
get a startup error if two of them define the same code. Spread them into one
object to get the richest param typing.

## Fit it to your app

An app that calls an AI service usually needs four changes to the ready-made
lists:

1. **Your own sentence.** "Add credits and try again" makes sense to you, but not to
   a customer who can't add credits.
2. **"Out of credit" from OpenAI and Anthropic.** Some services, such as OpenRouter
   and DeepSeek, send status 402 for that, and the lists know 402. OpenAI sends 429,
   the same number as "too many requests", and tells the two apart with a `type` and a
   `code` ([its error page](https://platform.openai.com/docs/guides/error-codes)).
   Anthropic sends 400 and the words "Your credit balance is too low".
   ([Its credits page](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers)
   shows the words, and [a bug report](https://github.com/anthropics/claude-code/issues/4208)
   shows the number.)
3. **A lost connection in Node.** Browsers say "Failed to fetch" or "Load failed", and
   the lists know those. Node says "fetch failed" or "terminated", and the AI libraries
   have words of their own, such as "Connection error."
4. **A request you cancelled.** When your own code stops a `fetch`, for example because
   the person left the page, the lists say it timed out. Leave this rule out if you also
   use `AbortController` for your time limits, because the two then look the same.

This file makes all four. Save it as `your-app.mjs` (it is also
[`examples/your-app.mjs`](../examples/your-app.mjs)) and run `node your-app.mjs`:

```js
import {
  aiPack,
  corePack,
  defineErrorsWith,
  errorTextOf,
} from "@gainratio/errors";

const unreachable = corePack["net.unreachable"];

/** Is this in the failure's text? */
const says = (failure, words) => words.test(errorTextOf(failure));

export const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    ...aiPack,
    "ai.provider.out_of_credits": {
      ...aiPack["ai.provider.out_of_credits"],
      // 1. Your own sentence, for people who can't add credits themselves.
      en: "Our AI helper is unavailable right now. Please try again later.",
      // 2. OpenAI sends 429 for this, and Anthropic sends 400.
      match: (failure) =>
        failure?.type === "insufficient_quota" ||
        failure?.code === "credit_balance_exhausted" ||
        says(failure, /credit balance is too low/i),
    },
    "net.unreachable": {
      ...unreachable,
      // 3. Node and the AI libraries have their own words for a lost connection.
      match: (failure) =>
        unreachable.match(failure) ||
        (failure?.status === undefined &&
          says(
            failure,
            /fetch failed|^terminated$|connection error|connection to .+ failed|cannot connect to API/i,
          )),
    },
    "request.cancelled": {
      ...corePack["request.cancelled"],
      // 4. Your own code stopped the request.
      match: (failure) =>
        failure?.name === "AbortError" || says(failure, /request was aborted/i),
    },
  },
);

const failures = [
  { status: 402 }, // no credit, at OpenRouter or DeepSeek
  { status: 429, type: "insufficient_quota" }, // no credit, at OpenAI
  { status: 400, message: "Your credit balance is too low" }, // at Anthropic
  { status: 429 }, // really too many requests
  new TypeError("fetch failed"), // the connection dropped, in Node
  new DOMException("Stopped", "AbortError"), // you cancelled it
];

for (const failure of failures) {
  const code = errors.classify(failure);
  console.log(code.padEnd(28), errors.describe(code));
}
```

The real output:

```text
ai.provider.out_of_credits   Our AI helper is unavailable right now. Please try again later.
ai.provider.out_of_credits   Our AI helper is unavailable right now. Please try again later.
ai.provider.out_of_credits   Our AI helper is unavailable right now. Please try again later.
http.rate_limited            Too many requests. Wait a moment and try again.
net.unreachable              Couldn't reach the server. Check your connection and try again.
request.cancelled            The request was cancelled.
```

Rules 2 to 4 are tested on the errors that the Anthropic, OpenAI and Vercel AI libraries
threw in January 2027, recorded in
[`ai-errors.jsonl`](../test/fixtures/ai-errors.jsonl). A small local server played the
part of the AI services. We have not tried a real account with no credit.

- **Keep it all in one object**, as above. If you pass your changes as a separate list,
  the same code is defined twice and you get a `DuplicateCodeError`.
- **In TypeScript**, `failure` has the type `unknown`, so say what you expect:
  `(failure as { type?: string } | null)?.type`.
- **If your app has translation files**, you can put your sentence there instead, under
  the key `errors.ai.provider.out_of_credits`. See
  [Show errors in the user's language](#show-errors-in-the-users-language).
- **The `{}` at the start** is for settings. There is one today: which code to use when
  nothing matches. See [Choose your own fallback code](#choose-your-own-fallback-code).

## What you can pass to `classify`

Pass it what went wrong. It looks at a number called `status`, at the error's `name`,
and at the text in its `message` (or in `body`, if that is text). A plain string works
too.

| What you have | What you get |
| --- | --- |
| The response from `fetch`, when `response.ok` is false | The code for its status, such as `http.not_found` for 404 |
| The error `fetch` throws when the connection drops | `net.unreachable` in a browser. In Node, [add rule 3](#fit-it-to-your-app) |
| A `fetch` that took too long | `request.timeout` |
| A `fetch` you cancelled | `request.timeout` too, unless you [add rule 4](#fit-it-to-your-app) |
| An error from the OpenAI or Anthropic library | The code for its status, and `request.timeout` when it took too long. For the rest, [add rules 2 to 4](#fit-it-to-your-app) |
| An error from the Vercel AI SDK | The real error is inside it, so take it out first, as below |
| A status that is on neither list, such as 400 or 422 | `internal.unknown`, the general message |

The Vercel AI SDK calls the number `statusCode`. After three tries it also puts the real
error inside another one. This handles both (it is also
[`examples/vercel-ai.mjs`](../examples/vercel-ai.mjs)):

```js
import { errors } from "./your-app.mjs";

/** The code for an error from the Vercel AI SDK. */
export function codeFor(error) {
  // It tries three times, then puts the real error in lastError.
  const real = error.lastError ?? error;
  return errors.classify({
    name: real.name,
    status: real.statusCode,
    type: real.data?.error?.type,
    message: real.message,
  });
}
```

One failure stays general with this library. If the connection drops halfway through an
answer, it only says that it could not read the answer.

## Classify a raw failure where it happens

```ts
try {
  await callApi();
} catch (err) {
  const code = errors.classify(err); // e.g. { status: 429 } -> "http.rate_limited"
  showError(errors.describe(code, {}, t)); // shown through YOUR i18next `t`
}
```

`describe` calls `t("errors.<code>", params)`. If that key is not translated
yet, it falls back to the catalog's English, so a raw key never reaches the
screen. `t` can be anything shaped like `t(key, params)`:

```ts
const es: Record<string, string> = {
  "errors.http.rate_limited": "Demasiadas solicitudes.",
};
const t = (key: string) => es[key] ?? key;

errors.describe("http.rate_limited", {}, t); // "Demasiadas solicitudes."
errors.describe("http.not_found", {}, t); // "That was not found on the server." (English fallback)
```

Set `i18nKey` on a catalog entry to use a different translation key.

## Show errors in the user's language

The package ships Spanish (`es`), Brazilian Portuguese (`pt`), and Hindi (`hi`)
for all 24 built-in codes in `corePack`, `aiPack`, `bundlePack`, and
`starterPack`. You load them into the [i18next](https://www.i18next.com/) your
app already uses, and pass your translation function to `describe` as its third
argument. Only the sentence changes. The code stays the same in every language,
so your logs and your API do too.

To try it, install both packages:

```bash
npm install @gainratio/errors i18next
```

Save this as `languages.mjs` (it is also
[`examples/languages.mjs`](../examples/languages.mjs)) and run
`node languages.mjs`:

```js
import { corePack, defineErrorsWith } from "@gainratio/errors";
import es from "@gainratio/errors/locales/es.json" with { type: "json" };
import pt from "@gainratio/errors/locales/pt.json" with { type: "json" };
import i18next from "i18next";

const errors = defineErrorsWith({}, corePack);

// Load the Spanish and Portuguese files that ship with the package into your
// own i18next. English needs no file: it comes from the list of codes.
await i18next.init({
  fallbackLng: "en",
  // describe() returns plain text, like its English. Escape it where you
  // render it, not here, or "&" comes back as "&amp;".
  interpolation: { escapeValue: false },
  resources: { es: { translation: es }, pt: { translation: pt } },
});

const code = errors.classify({ status: 429 }); // always "http.rate_limited"

for (const language of ["en", "es", "pt-BR", "fr"]) {
  const t = i18next.getFixedT(language);
  console.log(language.padEnd(6), errors.describe(code, {}, t));
}

// Values fill in the same way in every language.
const t = i18next.getFixedT("es");
console.log(errors.describe("config.missing", { field: "AI key & model" }, t));

// On the wire, only the title changes. The code and type never do.
const body = errors.toProblemDetails(
  code,
  {},
  { title: errors.describe(code, {}, t) },
);
console.log(JSON.stringify(body));
```

The real output:

```text
en     Too many requests. Wait a moment and try again.
es     Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.
pt-BR  Muitas solicitações. Aguarde um momento e tente de novo.
fr     Too many requests. Wait a moment and try again.
Falta un ajuste obligatorio: AI key & model.
{"type":"http.rate_limited","title":"Demasiadas solicitudes. Espera un momento e inténtalo de nuevo.","status":429}
```

The translation files are plain i18next JSON, nested the way i18next reads keys
by default (`errors` → `http` → `rate_limited`), with i18next's `{{name}}`
placeholders. The package never imports i18next. Any function shaped like
`t(key, params)` works in its place.

- **Which namespace.** `describe` asks for `errors.<code>` in your default
  namespace. If your error strings live in another namespace, load the files
  there and set `i18nKey: "myns:errors.http.rate_limited"` on the entry, or wrap
  `t` so it adds the namespace.
- **Flat keys.** If you set `keySeparator: false`, i18next wants flat keys such
  as `"errors.http.rate_limited"`. Flatten the files once when you load them.
- **Turn off HTML escaping.** Set `interpolation: { escapeValue: false }`.
  `describe` returns plain text, like its English, and you escape it where you
  render it. With i18next's default, values come back HTML-escaped (`&` becomes
  `&amp;`), in the screen text and in a Problem Details `title`.
- **Which language.** i18next picks it, from `lng` and `fallbackLng`. A regional
  language like `pt-BR` reads the `pt` file, and a language with no file falls
  back to English. The package itself never picks a language. The `pt` file is
  Brazilian Portuguese, so `pt-PT` readers get Brazilian wording.
- **No English file.** English comes from each entry's `en`, so a registry built
  from `starterPack` keeps its own English wording.
- **Your own codes.** Add `errors.<code>` keys to your translation files, or set
  `i18nKey` to reuse a key you already have. A key you have not translated yet
  shows the English sentence, never the raw key.

A server that answers in the caller's language passes the translated sentence as
the `title`. The `type` and every param stay the same, so clients can still
match on the code:

```ts
const t = i18next.getFixedT(userLanguage); // e.g. "pt-BR", from your own negotiation
errors.toProblemDetails(code, params, { title: errors.describe(code, params, t) });
```

## Send it from an API (RFC 9457)

`toProblemDetails` turns a code into the standard JSON for web APIs. This prints the
code, the sentence and the JSON for one failure (it is also
[`examples/out-of-credits.mjs`](../examples/out-of-credits.mjs)):

```js
import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

// Your app's error list: 10 everyday codes + 9 for calling an AI service.
const errors = defineErrorsWith({}, corePack, aiPack);

// A raw failure, e.g. what fetch() returned: "402 Payment Required".
const code = errors.classify({ status: 402 });

console.log(code);
console.log(errors.describe(code));
console.log(JSON.stringify(errors.toProblemDetails(code), null, 2));
```

The real output:

```text
ai.provider.out_of_credits
Your provider account is out of credits. Add credits and try again.
{
  "type": "ai.provider.out_of_credits",
  "title": "Your provider account is out of credits. Add credits and try again.",
  "status": 402
}
```

Values you pass along become fields in the JSON:

```ts
errors.toProblemDetails("http.rate_limited", { retryAfter: 30 });
// => { retryAfter: 30,
//      type: "http.rate_limited",
//      title: "Too many requests. Wait a moment and try again.",
//      status: 429 }
```

If you are starting from a raw failure, `problemFor` classifies it and builds the
body in one step. It also keeps the HTTP status that came in, which matters when
one code covers several statuses:

```ts
errors.problemFor({ status: 422 });
// => { type: "internal.unknown",
//      title: "Something went wrong. Try again.",
//      status: 422 }
```

`status` comes from the entry's first `httpStatus`. Pass `{ status }` or
`{ instance }` in the third argument to set them. Params become public fields in
the body, so never pass a secret. Reserved and unsafe names are dropped; the
full list is in [Architecture](ARCHITECTURE.md#the-json-bodys-safety-rules).

## Throw a coded error when you already know the cause

```ts
import { CanonicalError } from "@gainratio/errors";

// You know what happened, so there is nothing to classify.
throw errors.create("config.missing", { field: "STRIPE_KEY" });

// or without a registry:
new CanonicalError("config.missing", "config", { field: "STRIPE_KEY" });
```

A `CanonicalError` carries `code`, `params`, and `category`. Its `.message` is the code
(`"config.missing"`), not the English sentence, so the same failure always logs
the same searchable text. To show the sentence, call
`errors.describe(err.code, err.params)`.

## Choose your own fallback code

`classify` returns the fallback code when nothing else matches. It is
`internal.unknown` (exported as `DEFAULT_FALLBACK_CODE`) unless you set one:

```ts
import { defineErrorsWith } from "@gainratio/errors";

export const errors = defineErrorsWith({ fallbackCode: "shop.unknown" }, shopCodes);

errors.classify({ weird: true }); // "shop.unknown"
```

`defineErrorsWith` checks that the fallback code is in your catalog. If not, it
throws `UnregisteredFallbackError` at startup. This also means `aiPack` on its
own throws, because it does not include `internal.unknown`. The error says so and
names both fixes: add `corePack`, or set a `fallbackCode` that `aiPack` has:

```ts
defineErrorsWith({ fallbackCode: "ai.provider.server_error" }, aiPack);
```

`defineErrors(...fragments)` is the older entry point. It always falls back to
`internal.unknown` and does not check it.

## Rule order and priority

A broad `match` rule registered first can claim failures meant for a later,
more specific rule. `priority` fixes that. It defaults to `0`. Higher runs
earlier, and negative runs last.

```ts
const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    "db.query.timeout": {
      category: "timeout",
      priority: 10, // beats any default-priority rule, wherever it was registered
      match: (raw) => /db .*timeout/i.test(String((raw as Error)?.message ?? "")),
      en: "The database query timed out.",
    },
  },
);
```

To write your own `match` rules, use the exported helpers `errorNameOf`,
`errorTextOf`, and `httpStatusOf`. They read those fields from any thrown value
without crashing on odd inputs.

## Categories

`category` is how your UI and telemetry decide what to do: retry, open
settings, free up space. Seven are built in and exported as `KnownCategory`:

`provider` · `config` · `network` · `timeout` · `device` · `integrity` ·
`internal`

You can use any other string too. `Category` is
`KnownCategory | (string & Record<never, never>)`, so the seven still
autocomplete in an editor, and `auth`, `validation`, or `billing` type-check
without patching this library.

```ts
const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    "auth.session_expired": {
      category: "auth", // not one of the seven, still valid
      en: "Your session expired. Sign in again.",
    },
  },
);
```

## Configuration

There are no environment variables and no config files. The only registry-wide
setting is `fallbackCode`, passed as the first argument to `defineErrorsWith`.
Everything else is your catalog.

## Reference

| Export                                         | Kind  | What it does                                                        |
| ---------------------------------------------- | ----- | ------------------------------------------------------------------- |
| `defineErrors`                                 | fn    | Registers one or more catalog fragments and returns a typed `Registry` |
| `defineErrorsWith`                             | fn    | `defineErrors` plus `RegistryOptions` (today: a checked `fallbackCode`) |
| `DEFAULT_FALLBACK_CODE`                        | const | `"internal.unknown"`, the fallback when you set none                |
| `UnregisteredFallbackError`                    | class | Thrown when the `fallbackCode` is not in the catalog                |
| `corePack`                                     | const | 10 everyday codes, the pack to start from                           |
| `aiPack`                                       | const | 9 `ai.*` codes, for apps that call an AI model provider             |
| `bundlePack`                                   | const | 5 `bundle.*` codes, for apps that download a file to the device     |
| `starterPack`                                  | const | The original 18 codes, frozen for the repos that vendor them        |
| `CanonicalError`                               | class | `Error` subclass carrying `{ code, params, category }`              |
| `DuplicateCodeError`                           | class | Thrown when a code is defined in two fragments                      |
| `InvalidCatalogEntryError`                     | class | Thrown when an entry has the wrong shape, e.g. `httpStatus: 408` instead of `[408]` |
| `errorNameOf` / `errorTextOf` / `httpStatusOf` | fn    | Helpers for writing your own `match` rules                          |
| `@gainratio/errors/locales/es.json`, `pt.json`, `hi.json` | data | Spanish, Portuguese, and Hindi for every built-in code, as i18next JSON |

`Registry` methods: `classify(raw)`, `describe(code, params?, t?)` (`t` is any
`Translator`, including i18next's `t` as-is),
`toProblemDetails(code, params?, opts?)`, `problemFor(raw, params?, opts?)`, `create(code, params?)`, plus
`codes`, `has`, and `get`.

`CatalogEntry` fields: `category` (required), `en`, `params`, `i18nKey`,
`httpStatus`, `httpStatusRange`, `problemType`, `match`, `priority`.

Types: `Catalog`, `CatalogEntry`, `Category`, `KnownCategory`, `ErrorCode`,
`MatchRule`, `Params`, `ParamsFor`, `ParamValue`, `ProblemDetails`,
`ProblemOptions`, `Registry`, `RegistryOptions`, `TFunction`, `Translator`.

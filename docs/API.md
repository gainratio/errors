# API guide

**[@gainratio/errors](../README.md)** · A JavaScript and TypeScript library that shows people the same clear message for the same problem, everywhere in your app.

This page shows how to do each thing the library can do, with code you can copy:
add your own errors, show messages in another language, send an error from a
server, or throw one yourself. New here? Try the example in the
[README](../README.md) first. To see how it picks a code, read
[Architecture](ARCHITECTURE.md). The examples match v0.5.0, <!-- x-release-please-version -->
the current version on npm. "From 0.6.0 on" means that 0.5.0 does something else.
[Known problems in 0.5.0](#known-problems-in-050) says what to do until 0.6.0 is out.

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
time-out becomes `request.timeout`. Only "out of credit" is left for `aiPack`, and it
wins in either order. If a registry handles nothing but calls to an AI provider, put
`aiPack` first. Then they become `ai.provider.rate_limited` and `ai.request.timeout`.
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

Pass every value the sentence uses. If you leave one out, people see `…` in its place,
never `{sku}`. *(From 0.6.0 on. In 0.5.0 they see `{sku}`.)* The name of a value can only
have the letters A to Z, small or capital, digits and `_`. So write `{item_name}`, not
`{item-name}`.

Pass packs as separate arguments (`defineErrorsWith({}, corePack, aiPack)`) to
get a startup error if two of them define the same code. Spread them into one
object to get the richest param typing.

## Fit it to your app

"Add credits and try again" makes sense to whoever pays for the AI account, but not to
a customer who can't add credits. Keep the code and write your own sentence for it. Save
this as `your-app.mjs` (it is also [`examples/your-app.mjs`](../examples/your-app.mjs))
and run `node your-app.mjs`:

```js
import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    ...aiPack,
    "ai.provider.out_of_credits": {
      ...aiPack["ai.provider.out_of_credits"],
      // Your own sentence, for people who can't add credits themselves.
      en: "Our AI helper is unavailable right now. Please try again later.",
    },
  },
);

const code = errors.classify({ status: 402 }); // the AI account has no credit

console.log(code);
console.log(errors.describe(code));
```

The real output:

```text
ai.provider.out_of_credits
Our AI helper is unavailable right now. Please try again later.
```

- **Keep it all in one object**, as above. If you pass your changes as a separate list,
  the same code is defined twice and you get a `DuplicateCodeError`.
- **If your app has translation files**, you can put your sentence there instead, under
  the key `errors.ai.provider.out_of_credits`. See
  [Show errors in the user's language](#show-errors-in-the-users-language).
- **The `{}` at the start** is for settings. There is one today: which code to use when
  nothing matches. See [Choose your own fallback code](#choose-your-own-fallback-code).

## What you can pass to `classify`

Pass it what went wrong. It looks at the status number, at the error's `name`, `type` and
`code`, and at the text in its `message` (or in `body`, if that is text). A plain string
works too. If a server answered with an error status, `corePack` and `aiPack` go by that,
and not by the words: a 404 page is `http.not_found`, even if its text says "timeout". A
504, "Gateway Timeout", is `http.server_error`, and a 408 is `request.timeout`. The one
exception is an account with no credit, because OpenAI and Anthropic send a status that
means something else. `starterPack` is older: there, the word "timeout" beats the status.

If an error has no status and nothing on your list fits it, `classify` looks at its `cause`
instead, so `new Error("Could not load", { cause: error })` gets the code of `error`.

*(From 0.6.0 on. Version 0.5.0 gets part of this section wrong, such as an account with no
credit and a request you cancelled. [Known problems in 0.5.0](#known-problems-in-050) has the
list, and rules you can copy until you update.)*

| What you have | What you get |
| --- | --- |
| The response from `fetch`, when `response.ok` is false | The code for its status, such as `http.not_found` for 404 |
| The error `fetch` throws when the connection drops | `net.unreachable` |
| A `fetch` that took too long | `request.timeout`, if you [ask the signal too](#your-own-time-limit) |
| A `fetch` you cancelled with `controller.abort()` | `request.cancelled` |
| An error from the OpenAI, Anthropic or Vercel AI library | The code for what happened: no credit, too many requests, a lost connection, and so on |
| A status that is on neither list, such as 400 or 422 | `internal.unknown`, the general message |

Five things to know:

- **A 500 that no server sent.** Some libraries put one on the error when the connection
  fails, so you get `http.server_error`. With `http-errors`, which many Express apps use,
  classify the error before you pass it to `createError`. With Vercel's AI Gateway, classify
  `(error.lastError ?? error).cause ?? error`. The Vercel AI library uses that gateway when
  you name a model with text, such as `"openai/gpt-5"`. A wrong key for it gets the general
  message, because that error has no status.
- **An error inside a stream.** When OpenAI or Anthropic report a problem in the middle of a
  streamed answer, such as "Overloaded", the error has no status, so you get the general
  message.
- **A spending limit at OpenAI.** OpenAI can report this the same way as no credit. Then
  you get `ai.provider.out_of_credits` too, but adding credits won't help. The error's
  `code` says which one it is, such as `project_spend_limit_exceeded`
  ([OpenAI's list](https://developers.openai.com/api/docs/guides/error-codes)).
- **A limit per minute at Qwen.** Alibaba reports this the same way too, so you get
  `ai.provider.out_of_credits` when you only have to wait
  ([Alibaba's list](https://www.alibabacloud.com/help/en/model-studio/error-code)).
- **A connection that drops halfway through an answer.** The Vercel AI library only says
  that it could not read the answer, so you get the general message. You also get it in
  Firefox, and in Chrome if you read the answer piece by piece.

We test this on the errors that the OpenAI, Anthropic and Vercel AI libraries threw in
January 2027, recorded in [`ai-errors.jsonl`](../test/fixtures/ai-errors.jsonl). A small
local server played the part of the AI services. We have not tried a real account with no
credit.

### Your own time limit

`fetch(url, { signal: AbortSignal.timeout(5000) })` gives up after five seconds. But Safari
then throws the same error as for a request you cancelled yourself. So does Firefox while it
reads the answer, and so do the OpenAI and Anthropic libraries everywhere. Only the signal
knows which of the two it was, so ask the signal. This is
[`examples/time-limit.mjs`](../examples/time-limit.mjs):

```js
import { corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith({}, corePack);

/** The code for an error from a request. `signal` is the one you gave that request. */
export function codeFor(error, signal) {
  return errors.classify(signal.aborted ? signal.reason : error);
}

// In your app, signal is AbortSignal.timeout(5000), and fetch(url, { signal }) throws
// the error. This is how the two look in Safari when the time is up.
const signal = AbortSignal.abort(new DOMException("Time's up", "TimeoutError"));
const error = new DOMException("Fetch is aborted", "AbortError");

console.log(errors.classify(error)); // the error alone
console.log(codeFor(error, signal)); // the error and its signal
```

The real output:

```text
request.cancelled
request.timeout
```

*(From 0.6.0 on. Version 0.5.0 prints `request.timeout` twice, because it counts a request
you cancelled as timed out.)*

It works the same for the OpenAI, Anthropic and Vercel AI libraries. If you stop a slow
request yourself, with `controller.abort()`, it counts as cancelled. The OpenAI and
Anthropic libraries also have a `timeout` setting. With that one you don't need any of this.

### OpenAI or Anthropic through plain `fetch`

When you have no credit, OpenAI sends 429, as for too many requests, and Anthropic sends
400, as for any bad request. Only the answer itself says which it is, so pass that along
too. This is [`examples/plain-fetch.mjs`](../examples/plain-fetch.mjs):

```js
import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith({}, corePack, aiPack);

/** The code for a failed response from OpenAI or Anthropic. */
export async function codeFor(response) {
  const answer = await response.json().catch(() => null); // null if it isn't JSON
  return errors.classify({ ...answer?.error, status: response.status });
}

// In your app this comes from fetch, and you check response.ok first.
const response = Response.json(
  { error: { type: "insufficient_quota" } },
  { status: 429 },
);

console.log(errors.classify(response)); // the status alone
console.log(await codeFor(response)); // the status and the answer
```

The real output:

```text
http.rate_limited
ai.provider.out_of_credits
```

*(From 0.6.0 on. Version 0.5.0 prints `http.rate_limited` twice, unless you copy
[the rules for it](#known-problems-in-050).)*

## Classify a raw failure where it happens

```ts
try {
  await callApi();
} catch (err) {
  const code = errors.classify(err); // e.g. { status: 429 } -> "http.rate_limited"
  showError(errors.describe(code, {}, t)); // shown through YOUR i18next `t`
}
```

`describe` calls `t("errors.<code>", params)`, with
[the values the code declares](#which-values). If that key is not translated
yet, it falls back to the catalog's English, so a raw key never reaches the
screen. *(If your `t` returns nothing for such a key, or an empty text, that works
from 0.6.0 on. With 0.5.0 it has to return the key, as i18next does.)* `t` can be
anything shaped like `t(key, params)`:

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
  shows the English sentence, never the raw key. *(From 0.6.0 on also if it is still
  `""` in your file. In 0.5.0 that can leave the message blank.)*

A server that answers in the caller's language passes the translated sentence as
the `title`. The `type` and every param stay the same, so clients can still
match on the code:

```ts
const t = i18next.getFixedT(userLanguage); // e.g. "pt-BR", from your own negotiation
errors.toProblemDetails(code, params, { title: errors.describe(code, params, t) });
```

### Which values

Your translation function gets the values a code declares: the names in its `params`, and
the ones in its English sentence. So if a translation uses a value that the English doesn't,
list its name in `params`. Until you do, people see `…` there. A value you left out
arrives as `…` too.

Any other value stays out. i18next looks for its own settings among the values, so a stray
one named `lng` would switch the language, and one named `defaultValue` would replace the
English sentence. Two names always get through: `count` and `context`. i18next picks the form
of a translation by them, such as "one day" or "3 days", even if your English has only one.

*(From 0.6.0 on. Version 0.5.0 passes on every value you give it, and where one is missing,
people see `{{name}}`.)*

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

If the failure came with a 2xx, `problemFor` leaves it out, so your API doesn't report a
failure as a success. *(From 0.6.0 on. Version 0.5.0 keeps the 2xx.)*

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

You can also pass it to `classify` like any other error, for example in an outer
`catch`. If its code is on your list, you get that code back, whatever your rules say.
The one exception is an error that a Web Worker sent with `postMessage`. The browser
drops its `code`, so send `err.code` and `err.params` instead. *(From 0.6.0 on. Version
0.5.0 gives most of these errors the fallback code, so use `err.code` there.)*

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
without crashing on odd inputs. *(From 0.6.0 on. In 0.5.0 they crash if a field
throws when it is read.)*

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

## Known problems in 0.5.0

All of these are fixed on `main`. The fix comes with the next version, 0.6.0.

- **Some failures get the wrong code.** A request you cancelled gets `request.timeout`, and so
  does a failed answer with "timeout" in its text. An OpenAI account with no credit gets
  `http.rate_limited`. An Anthropic account with no credit, a connection that `fetch` loses in
  Node, a 408 with no text, and most errors from the Vercel AI library get the general code,
  `internal.unknown`.

  Until you update, copy [these rules](https://github.com/gainratio/errors/blob/c9b8aca/docs/API.md#fit-it-to-your-app),
  and [`codeFor`](https://github.com/gainratio/errors/blob/c9b8aca/docs/API.md#what-you-can-pass-to-classify)
  for errors from the Vercel AI library. They fix all but two: a failed answer with "timeout"
  in its text, and the 408. Delete both once you update. If you have an alert on
  `http.rate_limited` or `request.timeout`, check it before you update, because some of those
  failures get a new code.
- **An error this library made loses its code in `classify`.** Most get the fallback code. Use
  `err.code` instead.
- **An error of your own around another one gets the fallback code**, because `classify`
  doesn't look at its `cause`. Pass that `cause` to `classify` instead.
- **A value you leave out shows as `{sku}`**, or as `{{sku}}` in a translation. Pass every value
  that the sentence uses.
- **If your translation function returns nothing for a missing key, or an empty text, the
  screen stays empty.** Let it return the key, as i18next does. For keys that are still `""`
  in your file, set `returnEmptyString: false` in i18next.
- **`describe` without a code gives back nothing**, for example `describe(error.code)` when the
  error has none. Pass the error to `classify` first.
- **Your translation function gets every value you pass.** With i18next, one named `lng`
  switches the language, and one named `defaultValue` replaces the English sentence.
- **A wrong field in a list isn't found when your app starts**, unless it is `httpStatus`.
  Another one, such as `match: /closed/`, can crash `classify` or `describe` later.
- **`problemFor` keeps a 2xx**, so your API can report a failure as a success. Pass
  `{ status: 500 }` as the third argument.
- **`classify` crashes on an error with a field that throws when it is read.**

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
| `InvalidCatalogEntryError`                     | class | Thrown when a field of an entry has the wrong shape, e.g. `httpStatus: 408` instead of `[408]` *(from 0.6.0 on; 0.5.0 only checks `httpStatus`)* |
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

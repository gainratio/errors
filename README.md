# @gainratio/errors

A JavaScript and TypeScript library that shows people the same clear message for the same problem, everywhere in your app.

[![CI](https://github.com/gainratio/errors/actions/workflows/ci.yml/badge.svg)](https://github.com/gainratio/errors/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@gainratio/errors)](https://www.npmjs.com/package/@gainratio/errors)
[![License: MIT](https://img.shields.io/github/license/gainratio/errors)](LICENSE)

**[Website](https://open-source.gainratio.com/errors/)** · **[Guide](docs/API.md)** · **[How it works](docs/ARCHITECTURE.md)**

Say your app uses an AI service, and the account runs out of money. One
screen says "out of credits". Another says "check your model settings". The log
says "402 Payment Required". That is one problem described three ways. Some
users are told the wrong thing, and nobody knows what to search the logs for.

It gives each kind of failure one code and one sentence. You hand it
whatever went wrong. It hands back a code for your logs, such as
`ai.provider.out_of_credits`, and a sentence for the person looking at the
screen. It is free and adds no other packages to your project.

## Try it

You need Node 22.13 or newer. Make a new folder and install the library:

```bash
mkdir try-errors && cd try-errors && npm init -y && npm install @gainratio/errors
```

Save this as `try.mjs`:

```js
import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

// Start from two ready-made lists: everyday errors, and errors from AI services.
// The {} is for settings. You don't need any here.
const errors = defineErrorsWith({}, corePack, aiPack);

// Four failures:
const failures = [
  { status: 402 }, // the AI service said "Payment Required"
  { status: 429 }, // "Too Many Requests"
  new TypeError("Failed to fetch"), // the connection dropped, in a browser
  { status: 418 }, // something nobody planned for
];

for (const failure of failures) {
  const code = errors.classify(failure);
  console.log(code.padEnd(28), errors.describe(code));
}
```

Run `node try.mjs`. You should see:

```text
ai.provider.out_of_credits   Your provider account is out of credits. Add credits and try again.
http.rate_limited            Too many requests. Wait a moment and try again.
net.unreachable              Couldn't reach the server. Check your connection and try again.
internal.unknown             Something went wrong. Try again.
```

Put the code in your logs and the sentence on the screen. The last failure was
not on either list, so it got a general message.

In your own app, pass `classify` a failed response from `fetch`, the error `fetch`
threw, or an error from an AI library.
[See everything it accepts](docs/API.md#what-you-can-pass-to-classify).

"Add credits and try again" is meant for whoever pays for the AI account. If your
customers will see it, [put your own sentence there](docs/API.md#fit-it-to-your-app).

## What else it can do

- **Other languages.** Every built-in message also comes in Spanish, Portuguese
  and Hindi. They work with i18next, a translation library many apps use.
  [Show another language](docs/API.md#show-errors-in-the-users-language)
- **Your own errors.** Add a code and a sentence for anything special to your
  app, such as "sold out". [Add your own codes](docs/API.md#add-your-own-codes)
- **Errors from a server.** It can turn an error into the standard JSON format
  for web APIs (RFC 9457). [Send one from an API](docs/API.md#send-it-from-an-api-rfc-9457)

## When to use it

Use it when the same failure can show up on several screens, in your logs and in
your API, and you want them all to agree. If your app only needs one or two
error messages, write them by hand.

## What it does not do

- It does not log, retry, or report errors, and it never uses the network. Use it
  next to your logger, or an error tracker such as Sentry.
- It can't guess a cause that only your app knows. Add a code and a rule for that.
- It does not read the answer inside a `fetch` response. OpenAI and Anthropic only say
  "no credit" there, so [pass that along too](docs/API.md#openai-or-anthropic-through-plain-fetch).
- Version 0.5.0 gets some failures wrong: no credit at OpenAI or Anthropic, a `fetch` you
  cancel, a connection lost in Node, most Vercel AI errors, and any answer that says
  "timeout". Fixed on `main`, comes with the next version, 0.6.0. Some failures then get a new
  code, so check any alert on `http.rate_limited` or `request.timeout`. Until then,
  [these rules](https://github.com/gainratio/errors/blob/c9b8aca/docs/API.md#fit-it-to-your-app) fix most of it, with
  [`codeFor`](https://github.com/gainratio/errors/blob/c9b8aca/docs/API.md#what-you-can-pass-to-classify) for Vercel errors.
  [All known problems](docs/API.md#known-problems-in-050)
- It does not make messages safe for HTML, so escape them where you show them.
  Never pass in a password or a key: it can end up in the message or the JSON.
- We only test it in Node. It should work in a browser too, because nothing in it
  needs Node.
- It is not at version 1.0 yet, so functions can still change between versions.
  Error codes do not get renamed.

## Learn more

- [Guide to every feature](docs/API.md)
- [How it works](docs/ARCHITECTURE.md)
- [Work on the code](docs/GETTING_STARTED.md) and [how to contribute](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [What changed in each version](CHANGELOG.md)

Free to use under the [MIT license](LICENSE).

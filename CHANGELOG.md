# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

From 0.2.2 on, release-please writes each entry from the conventional-commit
messages merged since the last release (`feat:` under Added, `fix:` under
Fixed). Entries up to 0.2.1 were written by hand.

## Unreleased

<!-- release-please puts the next version's entry below this. Move these notes into it. -->

### Changed

- **Some failures get a new code in `corePack` and `aiPack`. If you have an alert on
  `http.rate_limited` or `request.timeout`, check it before you update.**

  | What happened                                                    | Before              | Now                          |
  | ---------------------------------------------------------------- | ------------------- | ---------------------------- |
  | Your OpenAI account has no credit                                | `http.rate_limited` | `ai.provider.out_of_credits` |
  | You cancelled the request yourself                               | `request.timeout`   | `request.cancelled`          |
  | A failed answer says "timeout", such as a 404 page with a script | `request.timeout`   | The code for its status      |

  If you pass `aiPack` first, the same goes for `ai.provider.rate_limited` and
  `ai.request.timeout`. A cancelled request also moves from the `timeout` category to
  `internal`. A 504 that says "Gateway Timeout" is now `http.server_error`, like any other.
- **If you wrap an error with `cause`, check your own rules and any alert on
  `internal.unknown`.** `new Error("Could not load", { cause: error })` used to get that code,
  so people saw "Something went wrong" where "Add credits" would have helped. Now it gets the
  code of `error`, whichever lists you use. The outer error still wins if a rule fits it, if it
  has a status, or if this library made it. So you see `internal.unknown` less often, and
  `problemFor` gives the status of the error underneath. Every rule is asked about the `cause`
  too, also those that look for a word such as "timeout". Your own rules can get any value
  there, not only an `Error`. To keep the general message for an error of yours, give it a rule.
- If you call OpenAI or Anthropic with plain `fetch`, you only get the new code for "no
  credit" when you pass their answer along.
  [The guide shows how](docs/API.md#openai-or-anthropic-through-plain-fetch).
- **If you set a time limit with a signal, add one line.** Safari reports
  `AbortSignal.timeout(5000)` as a request you cancelled. So does Firefox while it reads the
  answer, and so do the OpenAI and Anthropic libraries. Pass
  `signal.aborted ? signal.reason : error` to `classify`, and it counts as timed out
  everywhere. [The guide shows how](docs/API.md#your-own-time-limit). Slow requests you stop
  with `controller.abort()` count as cancelled.
- If you wrote your own `request.cancelled` entry, start it with
  `...corePack["request.cancelled"]`. Without the rule in there, a request you cancelled
  now gets the general code.
- **If a translation uses a value that the English sentence doesn't, list its name in the
  code's `params`. Until you do, people see `…` in its place.** `describe` now gives your
  translation function only the values a code declares, there or in its English sentence.
  Before, a stray value named `lng` switched the language in i18next, and one named
  `defaultValue` replaced the English sentence. `count` and `context` still get through,
  because i18next picks the form of a translation by them. If you passed `lng` or `ns` on
  purpose, pass `i18next.getFixedT(lng, ns)` as your translation function instead.
- A value you leave out shows as `…`, not as `{field}`, and your translation function gets
  `…` for it. If it comes last, after a colon, it disappears: "A required setting is missing:
  {field}." becomes "A required setting is missing."

### Fixed

- These used to get the general code, `internal.unknown`, and now get the right one: an
  Anthropic account with no credit, a connection lost by `fetch` in Node or by the OpenAI,
  Anthropic and Vercel AI libraries, and most other errors from the Vercel AI library. If you
  copied the rules for this from the guide, you can delete them.
- A 408 is a time-out, also when the error has no text. So is a server that never answers,
  when Node gives up on it.
- `classify` gives an error made with `create` or `new CanonicalError` its own code back,
  even if one of your rules matches it. Most of them used to get `internal.unknown`.
- A list with a wrong field, such as `httpStatusRange: 500` or `match: /closed/`, is
  refused when your app starts. The `InvalidCatalogEntryError` names the code and the field.
  Before, only `httpStatus` was checked. A wrong `match` or `en`, for example, crashed later,
  in `classify` or `describe`. A field that is `null` counts as left out. **A wrong field that
  did no harm, such as `priority: "10"`, now stops your app too.**
- If your translation function returns nothing for a code, an empty text, or something other
  than text, people see the English sentence. So a key that is still `""` in your translation
  file no longer leaves the message blank.
- `describe` without a code, such as `describe(error.code)` for an error that has none, gives
  the sentence of the fallback code. It used to give back nothing.
- `httpStatusOf` also reads `statusCode`, and it looks inside the error that the Vercel AI
  library wraps after three tries. Every list now gets that status, including
  `starterPack` and your own.
- The ready-made lists no longer throw on an error whose fields throw when they are read.
- `problemFor` no longer gives a failure a 2xx status.

`starterPack` keeps its old rules, so no other failure gets a new code there: the word
"timeout" still beats the status, and a request you cancelled still counts as timed out.

## [0.5.0](https://github.com/gainratio/errors/compare/v0.4.0...v0.5.0) (2026-11-10)

### Added

- **locales:** add Hindi locale (locales/hi.json) and enrich npm keywords ([#55](https://github.com/gainratio/errors/issues/55)) ([9b830e6](https://github.com/gainratio/errors/commit/9b830e607c5897afdf69689ee4e525726b99f0dd))

## [0.4.0](https://github.com/gainratio/errors/compare/v0.3.1...v0.4.0) (2026-10-25)

### Added

- add problemFor(raw) to preserve the observed HTTP status ([#50](https://github.com/gainratio/errors/issues/50)) ([31ac34d](https://github.com/gainratio/errors/commit/31ac34dbbbd04b77d4d9954425a1472665651a0a))

## [0.3.1](https://github.com/gainratio/errors/compare/v0.3.0...v0.3.1) (2026-10-15)

### Fixed

- a missing namespaced i18nKey falls back to English, not the bare key ([#46](https://github.com/gainratio/errors/issues/46)) ([c0e7dab](https://github.com/gainratio/errors/commit/c0e7dabcff933a1fac0dc14e10f86c158dfe51b8))

## [0.3.0](https://github.com/gainratio/errors/compare/v0.2.1...v0.3.0) (2026-10-15)

### Added

- ship Spanish and Portuguese for every built-in code, and accept i18next's t as-is ([#44](https://github.com/gainratio/errors/issues/44)) ([df35d55](https://github.com/gainratio/errors/commit/df35d55ef7eccb8c07738844fb940c6fd34a41b9))

## [0.2.1] - 2026-10-01

### Changed

- **Renamed to `@gainratio/errors`; old name deprecated.** New releases ship
  only as `@gainratio/errors`. `@edgeproc/errors` 0.2.0 and older keep
  installing. Change `npm install @edgeproc/errors` to
  `npm install @gainratio/errors` and update imports. No code change.

## [0.2.0] - 2026-09-26

A minor release: one new export (`InvalidCatalogEntryError`) and a stricter
`httpStatus` check at definition time. Nothing that worked before breaks,
except a catalog whose `httpStatus` could never match (see Fixed).

### Changed

- **README rewritten in plain English.** It now says who the package is for,
  the problem it solves, a runnable example with its real output, honest
  limits, and when to use something else. The deep reference moved to
  `docs/ARCHITECTURE.md` and `docs/API.md`. The npm `description` matches the
  new first line. The npmjs.com page picks this up on the next publish.
- `test/readme.contract.test.ts` now pins the new section order, the links to
  the technical docs, a banned-jargon list, and that the README's example
  output is exactly what `examples/try.mjs` prints.

### Added

- `docs/GETTING_STARTED.md`: from a fresh clone to a passing build and a first
  change, with every command run and timed.
- `examples/try.mjs`, the README example.
- `InvalidCatalogEntryError` (exported), with a `code` property naming the
  entry at fault.

### Fixed

- **`httpStatus: 408` crashed with "own is not iterable".** A bare number
  instead of a list crashed deep inside registry construction, and a list
  holding a non-integer (`["408"]`) made a rule that could never match.
  `defineErrors` and `defineErrorsWith` now reject both at definition time
  with `InvalidCatalogEntryError`:
  `Error code "x.timeout": httpStatus must be a list of whole-number HTTP statuses, like [408]. Got 408.`
  The accepted shape is unchanged (`readonly number[]`). A catalog with a
  non-integer status item used to register silently and now throws. That item
  never matched anything, so this only surfaces a rule that was already dead.
- **`defineErrorsWith({}, aiPack)` threw an error that did not say what to do.**
  `aiPack` has no catch-all code, so the default fallback `internal.unknown`
  is missing. That is still an error, but `UnregisteredFallbackError` now
  names both fixes: add a list that registers it (`corePack` does), or set
  `fallbackCode` to a code you register. For a fallback you chose yourself it
  says to add that code instead.

### Documented

- **Pack composition.** Lists passed to `defineErrors` / `defineErrorsWith`
  combine: every code is registered, and a code defined twice throws
  `DuplicateCodeError`. When two different codes claim the same status (both
  `corePack` and `aiPack` claim 401, 403, 404, 429, 5xx and timeouts), the list
  passed first wins. This was already the behavior. The README now says it next
  to the example, the example shows a 429, and a test pins every shared status
  in both orders.
- **`CanonicalError.message` is the code, on purpose.** It keeps log lines
  stable and searchable. The README now says so and shows
  `errors.describe(err.code, err.params)` for the sentence. No behavior change.

## [0.1.3] - 2026-09-23

### Changed

- **README follows the portfolio template.** A plain-language first screen
  (tagline, "At a glance", a real `classify({ status: 402 })` example with its
  pasted output), with the full reference kept below it. The npm `description`
  now equals the README tagline.

### Added

- `examples/out-of-credits.mjs`, the README's runnable example.
- `test/readme.contract.test.ts`, which keeps the README's first screen in
  shape: tagline equals the package description, at most four badges, the six
  "At a glance" labels, section order, the architecture-map link, and every
  relative link resolving.

## [0.1.2] - 2026-09-23

### Fixed

- **The release pipeline could not publish.** `npm publish` was handed
  `release/<pkg>.tgz`; npm parses a relative path with one interior slash as a
  GitHub `owner/repo` shorthand and tried to clone it over SSH, failing with
  exit 128. The argument is now `./`-anchored. This never affected installed
  code — only whether a release reached the registry.

- **Prototype-name lookups.** `get`, `describe`, `toProblemDetails`, and
  `create` read the catalog with a plain `map[code]`, so `get("constructor")`
  returned `Object.prototype.constructor` while `has("constructor")` correctly
  said `false`. Every lookup is now own-property only, and the merged catalog
  has a null prototype, so a fragment that registers its own `__proto__` code
  (e.g. from `JSON.parse`) keeps it as an entry instead of rewriting the
  prototype.

### Security

- **Reserved Problem Details members.** `toProblemDetails` spread caller params
  into the RFC 9457 body, so a param named `status`, `detail`, or `instance`
  could appear as that core member (`type` and `title` were already overwritten).
  Params named `type`, `title`, `status`, `detail`, or `instance` are now
  dropped from the body; they still reach `describe` for title interpolation.
  All other params remain public extension members, as now documented. The
  shape of a body built from non-reserved params is unchanged.
- **Hostile param names and values.** A param named `toJSON` was spread into
  the body as a member, so `JSON.stringify` called it and the caller's object
  replaced the whole serialized Problem Details, including all five RFC 9457
  core members. Params from `JSON.parse` could also put `__proto__` (with an
  object value), `constructor`, or `prototype` on the wire. `toProblemDetails`
  now never emits a param named `toJSON`, `__proto__`, `constructor`, or
  `prototype`, and emits a param only when its value is a string or a finite
  number, which is the declared `ParamValue` type. Objects, arrays, booleans,
  `null`, `undefined`, `NaN`, `±Infinity`, bigints (which made
  `JSON.stringify` throw), functions, and symbols are dropped from the body.
  This is a behaviour change only for callers that passed values outside
  `ParamValue`. Symbol-keyed and non-enumerable params were already excluded
  and still are. `describe` still receives every param for title
  interpolation. This matches the filter going into the Python mirror in
  edgeproc-core.
- **Prototype-pollution hardening (defense in depth).** The members of
  catalog entries (`problemType`, `i18nKey`, `en`, `httpStatus`,
  `httpStatusRange`, `match`, `priority`, `category`) and of
  `toProblemDetails` options (`status`, `title`, `instance`) were read through
  the prototype chain. If other code in the process polluted
  `Object.prototype`, those values leaked into `classify`, `describe`,
  `create`, and Problem Details bodies. For example, a polluted `match` claimed
  every raw failure for the first registered code. They are now read as own
  properties only. The raw-failure helpers (`httpStatusOf`, `errorNameOf`,
  `errorTextOf`) still read through the prototype chain on purpose, because a
  fetch `Response` exposes `status` as an inherited getter.
- **Release pipeline no longer exposes the npm publish credential to
  dependency code.** `publish.yml` called ci's reusable `ts-publish.yml`: one
  job held `id-token: write` (the npm OIDC credential) while it ran
  `pnpm install`, the gate, the build, and an unpinned
  `npm install -g npm@latest`. Any `v*` tag on any commit triggered it.
  `publish.yml` (same file name, so the npm trusted publisher still matches) is
  now two local jobs:
  - An unprivileged `build` job (`contents: read`) refuses a tag whose commit
    is not on `main` or whose name is not `v` + the `package.json` version. It
    then runs `pnpm install --frozen-lockfile`, `pnpm gate`, and `pnpm pack`,
    and uploads the tarball with its SHA-256.
  - A `publish` job holds `id-token: write`. It never checks out or installs
    anything. It verifies the checksum and publishes that exact tarball with
    `npm publish --provenance --access public`, using the npm bundled with a
    pinned Node 24.21.0 (npm 11.19.0; the job asserts the OIDC floor of
    11.5.1).

  `test/workflow-security.test.ts` now fails the gate if this split, the
  tag checks, or the no-`${{ }}`-in-shell rule regress, or if any workflow
  uses `@latest`.

## [0.1.1] - 2026-08-03

**The code is byte-identical to 0.1.0. Nothing was added, fixed, or removed.**
What changes is where the artifact came from, and that is the entire point of
this release.

0.1.0 was published by hand from a laptop, so it carries **no provenance
attestation** — nothing cryptographically ties that tarball to this repository
or to the commit it was built from. That was unavoidable rather than careless:
npm has no "pending publisher" state, so a package name must already exist
before a trusted publisher can attach to it. The first publish of any name
therefore cannot use OIDC. And a published version is immutable, so 0.1.0
cannot be re-published later to add provenance.

0.1.1 is the first release through the trusted-publisher rail
(`hseshadr/errors` → `publish.yml`, registered 2026-08-03). It is signed into
npm's transparency log by GitHub's OIDC token, with no credential stored in this
repository.

**Why a patch and not a minor.** No capability shipped, so a minor bump would
overstate it. More usefully, consumers already on `^0.1.0` pick this up on their
next install with no code change — `^0.1.0` resolves `>=0.1.1 <0.2.0` — which is
exactly the propagation an attested build wants. A 0.2.0 would have required a
manual bump in three repositories to deliver nothing but metadata.

Verify it yourself:

```sh
npm view @edgeproc/errors@0.1.1 dist.attestations
```

That must print a `predicateType` of `https://slsa.dev/provenance/v1`. It prints
empty **and exits 0** when provenance is absent, so read the value, not the exit
code.

## [0.1.0] - 2026-08-02

First public release.

### Added

- Initial `@edgeproc/errors` glue over two standards — **i18next** (descriptions)
  and **RFC 9457 Problem Details** (wire shape). Zero runtime dependencies, zero
  peer dependencies.
- `defineErrors(...fragments)` → a typed per-app `Registry`. Duplicate codes
  across fragments throw `DuplicateCodeError`.
- `defineErrorsWith(options, ...fragments)` — the same, with registry-wide
  options in front. Today that is `fallbackCode`: the code `classify` returns
  when nothing else claims a raw failure. It is **validated** — a fallback the
  catalog does not register throws `UnregisteredFallbackError` at registration
  instead of shipping a code your own registry does not contain onto the wire.
  `DEFAULT_FALLBACK_CODE` (`"internal.unknown"`) is the default.
- `registry.classify(raw)` — a small rule engine over duck-typed `.status` /
  `.name` / `.message` / `.body`. Precedence: `match` predicates (by `priority`,
  then registration order) → the exact `httpStatus` table → `httpStatusRange` →
  the fallback.
- `registry.describe(code, params, t)` — resolves `errors.<code>` via a
  consumer-provided i18next `t`, falling back to the catalog default English.
- `registry.toProblemDetails(code, params, opts)` — RFC 9457 shape.
- `registry.create(code, params)` and the `CanonicalError` class for throw-sites.
- `CatalogEntry.priority` — order among `match` predicates, higher first,
  default `0` (registration order). The escape hatch from the spread trap where
  a pack's broad `/timeout/i` rule claims a raw failure before your own specific
  rule ever runs.
- `CatalogEntry.httpStatusRange` — an inclusive `[min, max]` status range, so
  `[500, 599]` covers 501 / 507 / 522 / 599 instead of letting them fall through
  to the fallback. Consulted only after the exact `httpStatus` table.
- Three composable packs: `corePack` (10 domain-neutral codes — the one a new
  consumer should start from), `aiPack` (9 `ai.*` codes, only if you talk to an
  LLM provider), and `bundlePack` (5 `bundle.*` codes, only if you ship a
  downloadable artefact).
- `starterPack` — the original 18 codes, unchanged. Frozen for the repos that
  already vendor a byte-identical copy; new work should reach for the three
  packs above.
- `KnownCategory` (the seven categories shipped here) exported alongside
  `Category`, which is now open: a consumer can use `auth`, `validation` or
  `billing` without patching this library, and the known members still
  autocomplete.
- CI pins every GitHub Action to a full commit SHA, and
  `test/workflow-security.test.ts` fails the gate if one is ever unpinned or a
  workflow grants a top-level write scope.
- `.github/workflows/publish.yml` — npm release via OIDC Trusted Publishing on a
  `v*` tag push. No npm write token in this repo.

## License

MIT.

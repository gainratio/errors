// A workflow is executable code holding this repo's token. This file is the
// security gate on that surface.
//
// SUPPLY CHAIN — a `uses:` ref pinned to a moving tag (`@v5`) or a branch
// (`@main`) lets whoever controls that upstream ref run arbitrary code in this
// repo's CI. A full 40-hex commit SHA cannot be repointed, so the code we
// audited is the code that runs. Pinning is also TRANSITIVE: a pinned caller
// whose callee resolves a mutable ref at run time is not pinned at all, which
// is why first-party refs get no exemption here either.
//
// TOKEN SCOPE — a workflow with no top-level `permissions:` block inherits the
// repository default, which may be read-WRITE. Declaring a read-only scope at
// the top means a compromised step cannot push code or cut a release.
//
// This repo's ci.yml shipped with three unpinned actions (`actions/checkout@v5`,
// `pnpm/action-setup@v6`, `actions/setup-node@v5`) and nothing that could notice.
// Each rule below is paired with its own accept/reject cases so the rule itself
// is proven, not assumed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WORKFLOWS = fileURLToPath(
  new URL("../.github/workflows", import.meta.url),
);
const WORKSPACE = fileURLToPath(
  new URL("../pnpm-workspace.yaml", import.meta.url),
);
const DEPENDABOT = fileURLToPath(
  new URL("../.github/dependabot.yml", import.meta.url),
);
const PACKAGE = fileURLToPath(new URL("../package.json", import.meta.url));
const README = fileURLToPath(new URL("../README.md", import.meta.url));
const GETTING_STARTED = fileURLToPath(
  new URL("../docs/GETTING_STARTED.md", import.meta.url),
);
const ARCHITECTURE = fileURLToPath(
  new URL("../docs/ARCHITECTURE.md", import.meta.url),
);

/** Matches `uses: <ref>` / `- uses: <ref>`, stopping before a trailing comment. */
const USES = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm;

/** A whole `uses:` line: the ref, then an optional trailing `# comment`. */
const USES_LINE = /^\s*(?:-\s*)?uses:\s*([^\s#]+)[ \t]*(#.*)?$/gm;

/** The trailing comment names the release the SHA is, e.g. `# v7.0.1` or `# v6`. */
const RELEASE_COMMENT = /^# v\d+(?:\.\d+){0,2}\b/;

/** A pinned external ref must say which release its SHA is. */
const recordsRelease = (ref: string, comment: string | undefined): boolean =>
  ref.startsWith("./") || RELEASE_COMMENT.test(comment ?? "");

/** owner/repo[/sub/path]@<40 lowercase hex> */
const PINNED = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;

/** Local (`./`) actions ship in this commit, so they need no pin. */
const isImmutable = (ref: string): boolean =>
  ref.startsWith("./") || PINNED.test(ref);

/**
 * The value of the top-level `permissions:` key — any inline value plus every
 * following indented or comment line, stopping at the next column-0 key. Job
 * scopes live under `jobs:` and are deliberately NOT captured.
 */
const topLevelScope = (yaml: string): string | null =>
  /^permissions:(.*(?:\n[ \t#].*)*)/m.exec(yaml)?.[1] ?? null;

/** An explicit top-level scope that grants no write anywhere. */
const hasReadOnlyTopLevelScope = (yaml: string): boolean => {
  const scope = topLevelScope(yaml);
  return scope !== null && scope.trim() !== "" && !/\bwrite\b/.test(scope);
};

interface Workflow {
  readonly file: string;
  readonly yaml: string;
}

function readWorkflows(): readonly Workflow[] {
  return readdirSync(WORKFLOWS)
    .filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"))
    .map((file) => ({
      file,
      yaml: readFileSync(join(WORKFLOWS, file), "utf8"),
    }));
}

function refsOf({ file, yaml }: Workflow): readonly string[] {
  return [...yaml.matchAll(USES)].flatMap((m) =>
    m[1] === undefined ? [] : [`${file}: ${m[1]}`],
  );
}

/** Every `uses:` ref, across all workflows, that names a ci repository. */
const ciRefs = (): readonly string[] =>
  readWorkflows()
    .flatMap(refsOf)
    .map((entry) => entry.split(": ")[1] ?? "")
    .filter((ref) => /^[^/]+\/ci\//.test(ref));

describe("GitHub Actions supply chain", () => {
  it("finds workflows and refs to scan (guards against a vacuous pass)", () => {
    expect(readWorkflows().length).toBeGreaterThan(0);
    expect(readWorkflows().flatMap(refsOf).length).toBeGreaterThan(0);
  });

  it("pins every external action to a full commit SHA", () => {
    const unpinned = readWorkflows()
      .flatMap(refsOf)
      .filter((entry) => !isImmutable(entry.split(": ")[1] ?? ""));
    expect(unpinned).toEqual([]);
  });

  it("names the release of every pinned SHA in a trailing `# vX` comment", () => {
    // Dependabot rewrites pin and comment together. A SHA with no release
    // comment cannot be reviewed or bumped. No test here copies a SHA value:
    // the property (immutable ref + named release) is the contract, so a
    // Dependabot bump never trips this gate.
    const unlabelled = readWorkflows().flatMap(({ file, yaml }) =>
      [...yaml.matchAll(USES_LINE)]
        .filter((m) => !recordsRelease(m[1] ?? "", m[2]))
        .map((m) => `${file}: ${m[1]}`),
    );
    expect(unlabelled).toEqual([]);
  });
});

describe("GitHub Actions token scope", () => {
  it("gives every workflow an explicit read-only top-level scope", () => {
    const overscoped = readWorkflows()
      .filter(({ yaml }) => !hasReadOnlyTopLevelScope(yaml))
      .map(({ file }) => file);
    expect(overscoped).toEqual([]);
  });
});

// A secret is the one defect you cannot fix by reverting: once a credential is
// in the public history it is burned, and a revert only hides it from `HEAD`.
// So the scan has to run BEFORE the merge, on the pull request, not on a weekly
// sweep that finds it days later. This repo had no secret scan at all — it
// pinned ci's `ts-publish.yml` and nothing else, so no `gitleaks` check ever
// reported here and branch protection had nothing to require.
//
// CONTRACT CHANGE (2026-10-14): this block used to require gitleaks-action
// pinned to one commit SHA plus the org's GITLEAKS_LICENSE secret. Dependabot
// runs never receive secrets, so every Dependabot PR went red on this check.
// The scan now runs the free gitleaks CLI: a pinned version, its tarball
// verified against a pinned sha256, no secret and no token.
//
// These rules assert the WIRING. That the scan actually CATCHES a secret is
// proven separately, by planting one and watching the check go red on a PR.

/** The lines of the step that starts at `- uses: <prefix>`, or "" if absent. */
function stepOf(yaml: string, prefix: string): string {
  const lines = yaml.split("\n");
  const start = lines.findIndex((line) =>
    line.trimStart().startsWith(`- uses: ${prefix}`),
  );
  if (start === -1) return "";
  const indent = (lines[start] ?? "").indexOf("-");
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(
    (line) => line.trim() !== "" && line.search(/\S/) <= indent,
  );
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join("\n");
}

describe("secret scanning", () => {
  const ciYaml = (): string =>
    readWorkflows().find(({ file }) => file === "ci.yml")?.yaml ?? "";
  const gitleaksJob = (): string => jobsOf(ciYaml()).get("gitleaks") ?? "";

  it("finds the job and step it checks (guards against a vacuous pass)", () => {
    expect(
      stepOf("  - uses: a/b@c\n    env:\n      X: 1\n  - run: y", "a/b@"),
    ).toBe("  - uses: a/b@c\n    env:\n      X: 1");
    expect(stepOf("  - run: y", "a/b@")).toBe("");
    expect(gitleaksJob()).toContain("gitleaks git");
  });

  it("reports under the exact check name branch protection requires", () => {
    expect(ciYaml()).toMatch(
      /^ {2}gitleaks:\n {4}name: Secret scan \/ gitleaks$/m,
    );
  });

  it("no longer calls ci's retired reusable secret-scan brick", () => {
    expect(ciYaml()).not.toContain("secret-scan.yml@");
  });

  it("needs no secret, so Dependabot PRs can run it", () => {
    // A pull_request-triggered workflow that reads a secret is red on every
    // Dependabot PR, because Dependabot runs receive no secrets.
    expect(ciYaml()).not.toMatch(/\bsecrets\./);
    expect(gitleaksJob()).not.toContain("gitleaks/gitleaks-action");
  });

  it("verifies the pinned gitleaks tarball's sha256 before running it", () => {
    const job = gitleaksJob();
    expect(job).toMatch(/^\s+GITLEAKS_VERSION: "\d+\.\d+\.\d+"$/m);
    expect(job).toMatch(/^\s+GITLEAKS_SHA256: "[0-9a-f]{64}"$/m);
    expect(job).toContain("sha256sum --check --strict");
    expect(job.indexOf("sha256sum --check")).toBeLessThan(
      job.indexOf("gitleaks git"),
    );
  });

  it("keeps findings in the redacted job log only", () => {
    expect(gitleaksJob()).toContain("gitleaks git --redact");
    expect(gitleaksJob()).not.toContain("upload-artifact");
  });

  it("checks out every commit and sweeps full history, not just the event range", () => {
    const ci = ciYaml();
    expect(stepOf(ci, "actions/checkout@")).toMatch(/^\s+fetch-depth: 0$/m);
    expect(gitleaksJob()).toContain(
      'gitleaks git --redact --no-banner --log-opts="--all" .',
    );
  });

  it("grants the job only contents read", () => {
    expect(gitleaksJob()).toMatch(
      /^ {4}permissions:\n {6}contents: read\n {4}\S/m,
    );
  });

  it("runs the scan on pull requests, where a merge can still be stopped", () => {
    expect(ciYaml()).toMatch(/^on:(?:.|\n)*?^\s+pull_request:/m);
  });
});

describe("dependency security audit", () => {
  it("runs pnpm audit on a schedule and on demand", () => {
    const audit = readWorkflows().find(
      ({ file }) => file === "security-audit.yml",
    );
    expect(audit?.yaml).toMatch(/^on:(?:.|\n)*?^\s+schedule:/m);
    expect(audit?.yaml).toMatch(/^on:(?:.|\n)*?^\s+workflow_dispatch:/m);
    expect(audit?.yaml).toContain("pnpm audit --audit-level low");
  });

  it("never bypasses pnpm's native-build allowlist", () => {
    const bypasses = readWorkflows()
      .filter(({ yaml }) => yaml.includes("dangerously-allow-all-builds"))
      .map(({ file }) => file);
    expect(bypasses).toEqual([]);
  });

  it("quarantines newly published packages for 24 hours without escape hatches", () => {
    const workspace = readFileSync(WORKSPACE, "utf8");
    expect(workspace).toMatch(/^minimumReleaseAge: 1440$/m);
    expect(workspace).not.toMatch(/^minimumReleaseAgeExclude:/m);
    expect(workspace).not.toMatch(/^minimumReleaseAgeStrict: false$/m);
  });

  it("ships no scheduled Dependabot version-update configuration", () => {
    // Public repos carry Dependabot security updates only. The scheduled
    // version-update config is intentionally gone, not misconfigured.
    expect(existsSync(DEPENDABOT)).toBe(false);
  });

  it("leaves no retired ci catalog pin in the remaining workflow and manifest sources", () => {
    // The old config ignored hseshadr/ci* and gainratio/ci* because a bump past
    // ci-v3.3.0 breaks CI before any job starts. There is no version-update
    // config to hold that ignore list now, so the invariant is asserted from
    // what remains: neither the workflows nor the manifest names a ci pin, so
    // no updater has a central-ci pin to move.
    expect(ciRefs()).toEqual([]);
    expect(readFileSync(PACKAGE, "utf8")).not.toMatch(
      /(?:hseshadr|gainratio)\/ci\b|@gainratio\/ci\b/,
    );
  });

  it("documents the install-time supply-chain controls for developers", () => {
    const guide = readFileSync(GETTING_STARTED, "utf8");
    expect(guide).toContain("24-hour quarantine");
    expect(guide).toMatch(/native-build\s+allowlist/);
  });

  it("states the package boundary before the catalog reference", () => {
    const readme = readFileSync(README, "utf8");
    // The intro says what the package will not do before the reader meets
    // the lists of codes, and the limits get their own section.
    const boundary = readme.indexOf("does not log, retry, or report errors");
    const catalogs = readme.indexOf("## Which list of codes to start from");

    expect(boundary).toBeGreaterThan(0);
    expect(catalogs).toBeGreaterThan(0);
    expect(boundary).toBeLessThan(catalogs);
    expect(readme).toContain("## What it does not do");
    const architecture = readFileSync(ARCHITECTURE, "utf8");
    expect(architecture).toContain("No roadmap feature is implied");
  });
});

describe("the pin rule itself", () => {
  it.each([
    ["a moving major tag", "actions/checkout@v5"],
    ["the exact tag this repo shipped with", "pnpm/action-setup@v6"],
    ["an exact version tag", "actions/setup-node@v6.4.0"],
    ["a branch", "actions/checkout@main"],
    ["a short SHA", "actions/checkout@9c091bb"],
    // 39 hex — one short of a real SHA.
    [
      "a truncated SHA",
      "actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e",
    ],
    [
      "an uppercase SHA",
      "actions/checkout@9C091BB21B7C1C1D1991BB908D89E4E9DDDFE3E0",
    ],
    ["no ref at all", "actions/checkout"],
    // First-party is not the same as trustworthy: a nested mutable ref inside a
    // reusable workflow still resolves at run time, so it gets no exemption.
    [
      "a first-party ref on a moving tag",
      "gainratio/ci/.github/workflows/frontend-gate.yml@ci-v2",
    ],
  ])("rejects %s", (_label, ref) => {
    expect(isImmutable(ref)).toBe(false);
  });

  it.each([
    [
      "a pinned action",
      "actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0",
    ],
    [
      "a pinned reusable workflow with a subpath",
      "gainratio/ci/.github/workflows/frontend-gate.yml@bc68fde66f0805971e1b9aa444933b7975da80b1",
    ],
    ["a local action", "./.github/actions/setup"],
  ])("accepts %s", (_label, ref) => {
    expect(isImmutable(ref)).toBe(true);
  });

  it("flags an unpinned ref that appears alongside pinned ones", () => {
    const refs = [
      "actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0",
      "pnpm/action-setup@v6",
    ];
    expect(refs.filter((r) => !isImmutable(r))).toEqual([
      "pnpm/action-setup@v6",
    ]);
  });

  it.each([
    ["a full version", "# v7.0.1"],
    ["a major only", "# v6"],
    ["a version with a note after it", "# v5.0.0 (release-please)"],
  ])("accepts a release comment with %s", (_label, comment) => {
    expect(recordsRelease(`actions/checkout@${"a".repeat(40)}`, comment)).toBe(
      true,
    );
  });

  it.each([
    ["no comment", undefined],
    ["a comment with no version", "# pinned"],
    ["a bare version with no v", "# 7.0.1"],
  ])("rejects a pinned SHA with %s", (_label, comment) => {
    expect(recordsRelease(`actions/checkout@${"a".repeat(40)}`, comment)).toBe(
      false,
    );
  });

  it("reads the trailing comment off a real uses: line", () => {
    const yaml = [
      "      - uses: actions/checkout@abc # v7.0.1",
      "        uses: pnpm/action-setup@def",
    ].join("\n");
    expect([...yaml.matchAll(USES_LINE)].map((m) => [m[1], m[2]])).toEqual([
      ["actions/checkout@abc", "# v7.0.1"],
      ["pnpm/action-setup@def", undefined],
    ]);
  });

  it("extracts refs from real workflow syntax, ignoring comments", () => {
    const yaml = [
      "      - uses: actions/checkout@abc # v7",
      "        uses: pnpm/action-setup@def",
      "      # uses: not/a-real@ref",
    ].join("\n");
    expect([...yaml.matchAll(USES)].map((m) => m[1])).toEqual([
      "actions/checkout@abc",
      "pnpm/action-setup@def",
    ]);
  });
});

describe("the token-scope rule itself", () => {
  it.each([
    ["no permissions block at all", "name: CI\non:\n  push:\njobs:\n  a:\n"],
    ["an empty permissions block", "permissions:\njobs:\n  a:\n"],
    ["a blanket write-all", "permissions: write-all\njobs:\n  a:\n"],
    ["a top-level write grant", "permissions:\n  contents: write\njobs:\n"],
    [
      "one write hidden among reads",
      "permissions:\n  contents: read\n  packages: write\njobs:\n",
    ],
  ])("rejects %s", (_label, yaml) => {
    expect(hasReadOnlyTopLevelScope(yaml)).toBe(false);
  });

  it.each([
    ["a read-only scope", "permissions:\n  contents: read\njobs:\n  a:\n"],
    ["an inline read-all", "permissions: read-all\njobs:\n  a:\n"],
    [
      "a job-level write under a read-only top level",
      "permissions:\n  contents: read\njobs:\n  publish:\n    permissions:\n      id-token: write\n",
    ],
  ])("accepts %s", (_label, yaml) => {
    expect(hasReadOnlyTopLevelScope(yaml)).toBe(true);
  });
});

// RELEASE PIPELINE — the npm credential is the short-lived OIDC token a job
// with `id-token: write` can mint. The first OIDC pipeline here called ci's
// reusable ts-publish.yml, which ran `pnpm install`, the gate, and the build in
// the SAME job that held that scope, then `npm install -g npm@latest`: every dev
// dependency's install script, test, and build plugin — and whatever npm
// published as `latest` that minute — could mint a token and publish as this
// package. And ANY `v*` tag, on any commit, fired it.
//
// The split: an unprivileged `build` job proves the tag (on main, names the
// package.json version) and produces the tarball; a `publish` job that never
// checks out or installs anything publishes exactly that tarball. The file
// name stays `publish.yml` because npm's trusted publisher is bound to it.

/** The body of every `run:` step, inline or block scalar. */
function runScripts(yaml: string): readonly string[] {
  const lines = yaml.split("\n");
  const scripts: string[] = [];
  lines.forEach((line, i) => {
    const m = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(line);
    if (!m) return;
    const indent = m[1]?.length ?? 0;
    const inline = m[2] ?? "";
    if (!/^[|>]/.test(inline)) {
      scripts.push(inline);
      return;
    }
    const body: string[] = [];
    for (const next of lines.slice(i + 1)) {
      if (next.trim() !== "" && next.search(/\S/) <= indent) break;
      body.push(next);
    }
    scripts.push(body.join("\n"));
  });
  return scripts;
}

/**
 * Whether an executable (non-comment) line installs or uses `@latest`. Comments
 * may name the pattern they forbid.
 */
const hasFloatingLatest = (yaml: string): boolean =>
  yaml
    .split("\n")
    .some((line) => !/^\s*#/.test(line) && /@latest\b/.test(line));

/** Each job under `jobs:`, keyed by its id, as raw YAML text. */
function jobsOf(yaml: string): ReadonlyMap<string, string> {
  const jobs = new Map<string, string>();
  const section = yaml.split(/^jobs:\s*$/m)[1] ?? "";
  const parts = section.split(/^ {2}([\w-]+):\s*$/m);
  for (let i = 1; i < parts.length; i += 2) {
    jobs.set(parts[i] ?? "", parts[i + 1] ?? "");
  }
  return jobs;
}

// PUBLISH TARGET — `npm publish <arg>` does not treat `<arg>` as a filename.
// npm runs it through package-spec parsing first, where a bare `a/b` is a
// GitHub shorthand: `npm publish release/pkg-0.1.2.tgz` resolved to the repo
// `release/pkg-0.1.2.tgz` and died on `git ls-remote ssh://git@github.com/...`
// (Permission denied (publickey)), exit 128 — the release never reached npm.
// Only a path-anchored spec (`./`, `../`, `/`, `~/`) is read as a local file.
// The anchor may sit on the argument or inside the glob it expands from, so
// the rule resolves one `${arr[0]}` hop before judging.

/** A spec npm reads as a local file rather than a registry/GitHub shorthand. */
const isLocalPathSpec = (spec: string): boolean =>
  /^(?:\.{1,2}\/|\/|~\/)/.test(spec);

/** The positional argument of `npm publish`, or null when it publishes the cwd. */
function publishSpec(script: string): string | null {
  const args = /npm publish\s+([^\n]*)/.exec(script)?.[1];
  if (args === undefined) return null;
  const first = args.trim().split(/\s+/)[0] ?? "";
  if (first === "" || first.startsWith("-")) return null;
  return first.replace(/^["']|["']$/g, "");
}

/** `${name[0]}` resolved through its `name=(glob)` assignment in the same script. */
function resolveArrayRef(spec: string, script: string): string {
  const name = /^\$\{(\w+)\[0\]\}$/.exec(spec)?.[1];
  if (name === undefined) return spec;
  return new RegExp(`${name}=\\(([^)]*)\\)`).exec(script)?.[1]?.trim() ?? spec;
}

/** The spec npm actually parses, after one array-expansion hop. */
function effectivePublishSpec(script: string): string | null {
  const spec = publishSpec(script);
  if (spec === null || isLocalPathSpec(spec)) return spec;
  return resolveArrayRef(spec, script);
}

describe("release pipeline (publish.yml)", () => {
  const publishYaml = (): string =>
    readFileSync(join(WORKFLOWS, "publish.yml"), "utf8");

  it("keeps the trusted-publisher filename and the v* tag trigger", () => {
    expect(publishYaml()).toMatch(/^on:\n {2}push:\n {4}tags: \["v\*"\]/m);
  });

  it("no longer delegates to a reusable workflow", () => {
    expect(publishYaml()).not.toMatch(/uses:\s*[^\s#]*\.github\/workflows\//);
  });

  it("splits an unprivileged build from the credentialed publish", () => {
    const jobs = jobsOf(publishYaml());
    expect([...jobs.keys()]).toEqual(["build", "publish"]);
    const build = jobs.get("build") ?? "";
    const publish = jobs.get("publish") ?? "";
    expect(build).toMatch(/permissions:\n\s+contents: read\n/);
    expect(build).not.toContain("id-token");
    expect(publish).toMatch(/needs: build\n/);
    expect(publish).toMatch(/id-token: write/);
  });

  it("grants id-token only to the job that never checks out or installs", () => {
    const publish = jobsOf(publishYaml()).get("publish") ?? "";
    expect(publish).not.toContain("actions/checkout");
    expect(publish).not.toContain("pnpm");
    expect(publish).not.toMatch(/npm (?:install|i|ci)\b/);
    expect(publish).toContain("actions/download-artifact@");
    // INVERTED 2026-09-23: this line previously pinned the unanchored spec
    // `"${tarballs[0]}"` as the contract. That spec is the v0.1.2 release
    // failure, so the assertion was encoding the defect as the requirement.
    expect(publish).toMatch(
      /npm publish "\.\/\$\{tarballs\[0\]\}" --provenance --access public/,
    );
  });

  it("publishes a local path, not a spec npm resolves as a GitHub repo", () => {
    const publish = jobsOf(publishYaml()).get("publish") ?? "";
    const spec = effectivePublishSpec(publish);
    expect(spec).not.toBeNull();
    expect(isLocalPathSpec(spec ?? "")).toBe(true);
  });

  it("refuses a tag that is not on main or does not name the version", () => {
    const build = runScripts(jobsOf(publishYaml()).get("build") ?? "").join(
      "\n",
    );
    expect(build).toMatch(
      /git fetch --no-tags origin \+refs\/heads\/main:refs\/remotes\/origin\/main/,
    );
    expect(build).toContain(
      'git merge-base --is-ancestor "$GITHUB_SHA" origin/main',
    );
    expect(build).toContain('"$RELEASE_TAG" != "v$version"');
    expect(publishYaml()).toMatch(/RELEASE_TAG: \$\{\{ github\.ref_name \}\}/);
  });

  it("gates and packs from the frozen lockfile before publishing", () => {
    const build = runScripts(jobsOf(publishYaml()).get("build") ?? "").join(
      "\n",
    );
    for (const step of [
      "pnpm install --frozen-lockfile",
      "pnpm gate",
      "pnpm pack --pack-destination release",
    ]) {
      expect(build).toContain(step);
    }
  });

  it("never interpolates an expression into a shell script", () => {
    const injected = runScripts(publishYaml()).filter((s) => s.includes("${{"));
    expect(injected).toEqual([]);
  });

  it("uses no dependency cache in the release workflow", () => {
    expect(publishYaml()).not.toMatch(/^\s+cache:/m);
    expect(publishYaml().match(/package-manager-cache: false/g)).toHaveLength(
      2,
    );
  });

  it("installs no floating tool version in any workflow", () => {
    const floating = readWorkflows()
      .filter(({ yaml }) => hasFloatingLatest(yaml))
      .map(({ file }) => file);
    expect(floating).toEqual([]);
  });
});

// RELEASE-PLEASE — merging the release PR is the release. release-please.yml
// runs on every push to main. It keeps the release PR open and, when that PR
// merges, creates the `v<version>` tag and GitHub release.
//
// A tag or PR created with the default GITHUB_TOKEN starts no `push` or
// `pull_request` workflow (GitHub's recursion guard), but `workflow_dispatch`
// always does. So release-please.yml dispatches publish.yml AT THE TAG, which
// keeps the npm OIDC claim `workflow = publish.yml` that the trusted publisher
// is bound to, and dispatches ci.yml on the release PR's branch so its
// required checks report. release-please.yml itself never holds `id-token`.
describe("release automation (release-please.yml)", () => {
  const releaseYaml = (): string =>
    readFileSync(join(WORKFLOWS, "release-please.yml"), "utf8");
  const releaseJob = (): string =>
    jobsOf(releaseYaml()).get("release-please") ?? "";
  const scripts = (): string => runScripts(releaseJob()).join("\n");

  it("runs on pushes to main and nothing else", () => {
    expect(releaseYaml()).toMatch(
      /^on:\n {2}push:\n {4}branches: \[main\]\n\n/m,
    );
  });

  it("runs release-please pinned to a commit SHA", () => {
    expect(releaseJob()).toMatch(
      /uses: googleapis\/release-please-action@[0-9a-f]{40} # v\d+\.\d+\.\d+\n/,
    );
  });

  it("grants write scopes to the release job only, and never id-token", () => {
    expect([...jobsOf(releaseYaml()).keys()]).toEqual(["release-please"]);
    for (const scope of ["contents", "pull-requests", "actions"]) {
      expect(releaseJob()).toMatch(new RegExp(`\\n\\s+${scope}: write\\b`));
    }
    expect(releaseYaml()).not.toContain("id-token");
  });

  it("dispatches publish.yml at the release tag when a release is created", () => {
    expect(releaseJob()).toMatch(
      /if: \$\{\{ steps\.release\.outputs\.release_created == 'true' \}\}/,
    );
    expect(releaseJob()).toMatch(
      /RELEASE_TAG: \$\{\{ steps\.release\.outputs\.tag_name \}\}/,
    );
    expect(scripts()).toContain(
      'gh workflow run publish.yml --repo "$GITHUB_REPOSITORY" --ref "$RELEASE_TAG"',
    );
  });

  it("dispatches CI on the release PR branch so required checks report", () => {
    expect(releaseJob()).toMatch(
      /if: \$\{\{ steps\.release\.outputs\.prs_created == 'true' \}\}/,
    );
    expect(releaseJob()).toMatch(
      /RELEASE_PR: \$\{\{ steps\.release\.outputs\.pr \}\}/,
    );
    expect(scripts()).toContain(
      'release_branch="$(jq -r \'.headBranchName\' <<<"$RELEASE_PR")"',
    );
    expect(scripts()).toContain(
      'gh workflow run ci.yml --repo "$GITHUB_REPOSITORY" --ref "$release_branch"',
    );
  });

  it("never parses a release-please output inside an expression", () => {
    // INVERTED 2026-10-03: the previous test pinned
    // `RELEASE_BRANCH: ${{ fromJSON(steps.release.outputs.pr).headBranchName }}`
    // as the contract. On the first run on main (no release PR, so `pr` is
    // empty) GitHub evaluated that env expression anyway and failed the job:
    // "Error reading JToken from JsonReader" (run 37135438146). The raw output
    // goes into env as a string; jq parses it inside the gated step.
    expect(releaseYaml()).not.toMatch(/fromJSON\(/);
  });

  it("never interpolates an expression into a shell script", () => {
    expect(runScripts(releaseYaml()).filter((s) => s.includes("${{"))).toEqual(
      [],
    );
  });

  it("lets publish.yml and ci.yml be dispatched", () => {
    const onBlock = (file: string): string =>
      /^on:\n((?: {2}.*\n|\n)*)/m.exec(
        readFileSync(join(WORKFLOWS, file), "utf8"),
      )?.[1] ?? "";
    expect(onBlock("publish.yml")).toMatch(/^ {2}workflow_dispatch:/m);
    expect(onBlock("ci.yml")).toMatch(/^ {2}workflow_dispatch:/m);
  });

  it("publishes a dispatched run only from a tag ref", () => {
    // A dispatch on a branch named like a tag (`v0.2.2`) would otherwise pass
    // the tag == version check. Only a tag ref may publish.
    const build = runScripts(
      jobsOf(readFileSync(join(WORKFLOWS, "publish.yml"), "utf8")).get(
        "build",
      ) ?? "",
    ).join("\n");
    expect(build).toContain('if [ "$GITHUB_REF_TYPE" != "tag" ]; then');
  });
});

describe("the release-pipeline helpers themselves", () => {
  it("flags @latest on an executable line but not in a comment", () => {
    expect(hasFloatingLatest("      - run: npm i -g npm@latest\n")).toBe(true);
    expect(hasFloatingLatest("# npm@latest is forbidden\n")).toBe(false);
    expect(hasFloatingLatest("      - run: npm i -g npm@11.19.0\n")).toBe(
      false,
    );
  });

  it("splits jobs by their two-space id lines", () => {
    const yaml = "on: push\njobs:\n  a:\n    x: 1\n  b-c:\n    y: 2\n";
    expect([...jobsOf(yaml).entries()]).toEqual([
      ["a", "\n    x: 1\n"],
      ["b-c", "\n    y: 2\n"],
    ]);
  });

  it("reads inline and block-scalar run steps, stopping at dedent", () => {
    const yaml = [
      "    steps:",
      "      - run: echo one",
      "      - name: two",
      "        run: |",
      "          echo two",
      "",
      "          echo three",
      "      - uses: x/y@z",
    ].join("\n");
    expect(runScripts(yaml)).toEqual([
      "echo one",
      "          echo two\n\n          echo three",
    ]);
  });

  it("accepts only path-anchored publish specs", () => {
    for (const ok of ["./release/p.tgz", "../p.tgz", "/tmp/p.tgz", "~/p.tgz"]) {
      expect(isLocalPathSpec(ok)).toBe(true);
    }
    // The v0.1.2 failure, plus the other shapes npm resolves off-disk.
    for (const bad of [
      "release/p.tgz",
      "p.tgz",
      "@gainratio/errors",
      "user/repo",
    ]) {
      expect(isLocalPathSpec(bad)).toBe(false);
    }
  });

  it("reads the publish argument, ignoring flags and quotes", () => {
    expect(publishSpec('npm publish "./release/p.tgz" --provenance')).toBe(
      "./release/p.tgz",
    );
    expect(publishSpec("npm publish 'a/b.tgz'")).toBe("a/b.tgz");
    // A bare directory publish has no positional target, and that is legal.
    expect(publishSpec("npm publish --access public")).toBeNull();
    expect(publishSpec("pnpm gate")).toBeNull();
  });

  it("resolves the publish spec through its glob before judging it", () => {
    const unanchored = 'tarballs=(release/*.tgz)\nnpm publish "${tarballs[0]}"';
    expect(effectivePublishSpec(unanchored)).toBe("release/*.tgz");
    expect(isLocalPathSpec(effectivePublishSpec(unanchored) ?? "")).toBe(false);

    // Anchoring either the argument or the glob fixes it; both must pass.
    const onArg = 'tarballs=(release/*.tgz)\nnpm publish "./${tarballs[0]}"';
    expect(effectivePublishSpec(onArg)).toBe("./${tarballs[0]}");
    const onGlob = 'tarballs=(./release/*.tgz)\nnpm publish "${tarballs[0]}"';
    expect(effectivePublishSpec(onGlob)).toBe("./release/*.tgz");
    for (const fixed of [onArg, onGlob]) {
      expect(isLocalPathSpec(effectivePublishSpec(fixed) ?? "")).toBe(true);
    }
  });
});

// biome.json used to name a hosted schema URL with a version literal
// (2.5.3) that drifted from the installed CLI (2.5.15) on every Dependabot
// bump. Pointing at the schema the installed package ships means the editor
// schema IS the CLI's schema, with nothing to re-pin.
describe("biome config schema", () => {
  const BIOME_CONFIG = fileURLToPath(new URL("../biome.json", import.meta.url));

  it("points at the schema file the installed biome package ships", () => {
    const schema: unknown = JSON.parse(
      readFileSync(BIOME_CONFIG, "utf8"),
    ).$schema;
    expect(schema).toBe(
      "./node_modules/@biomejs/biome/configuration_schema.json",
    );
    expect(
      existsSync(
        fileURLToPath(new URL(`../${String(schema)}`, import.meta.url)),
      ),
    ).toBe(true);
  });
});

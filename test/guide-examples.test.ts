// The functions people copy from the guide, on what `fetch` really gives them.
// test/readme.contract.test.ts checks that the guide quotes these files exactly.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The `codeFor` of an example, without what the example prints. */
async function codeForIn(example: string) {
  const quiet = vi.spyOn(console, "log").mockReturnValue();
  const file = new URL(`../examples/${example}`, import.meta.url).href;
  const { codeFor } = await import(/* @vite-ignore */ file);
  quiet.mockRestore();
  return codeFor;
}

describe("plain-fetch.mjs", () => {
  const noCredit = "Your credit balance is too low";
  const page = "<html>Bad gateway</html>";

  let codeFor: (response: Response) => Promise<string>;
  beforeAll(async () => {
    codeFor = await codeForIn("plain-fetch.mjs");
  });

  it.each([
    ["no credit at OpenAI", 429, { error: { type: "insufficient_quota" } }],
    ["no credit at Anthropic", 400, { error: { message: noCredit } }],
  ])("knows %s", async (_what, status, answer) => {
    expect(await codeFor(Response.json(answer, { status }))).toBe(
      "ai.provider.out_of_credits",
    );
  });

  it.each([
    ["a web page", new Response(page, { status: 502 })],
    ["nothing", new Response(null, { status: 502 })],
    ["null", Response.json(null, { status: 502 })],
    ["an answer with no error in it", Response.json({}, { status: 502 })],
  ])("goes by the status when the answer is %s", async (_what, response) => {
    expect(await codeFor(response)).toBe("http.server_error");
  });
});

describe("time-limit.mjs", () => {
  const SOON_MS = 50;

  let codeFor: (error: unknown, signal: AbortSignal) => string;
  let url: string;
  const server = createServer((request, response) => {
    if (request.url === "/halfway") response.write("The first half");
  }); // It never ends an answer.

  beforeAll(async () => {
    codeFor = await codeForIn("time-limit.mjs");
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  /** The code for what `fetch` throws when this signal stops it. */
  async function codeAfter(path: string, signal: AbortSignal) {
    const answer = async () => (await fetch(url + path, { signal })).text();
    return codeFor(await answer().catch((thrown) => thrown), signal);
  }

  it.each(["/never", "/halfway"])(
    "tells a fetch that ran out of time from one you stopped (%s)",
    async (path) => {
      const limit = AbortSignal.timeout(SOON_MS);
      expect(await codeAfter(path, limit)).toBe("request.timeout");

      const stop = new AbortController();
      setTimeout(() => stop.abort(), SOON_MS);
      expect(await codeAfter(path, stop.signal)).toBe("request.cancelled");
    },
  );

  // Seen in January 2027. They throw this for both, so only the signal knows.
  it.each([
    ["Safari 27", "AbortError", "Fetch is aborted"],
    ["Firefox 159, halfway", "AbortError", "The operation was aborted. "],
    ["the OpenAI library", "Error", "Request was aborted."],
  ])("tells them apart in %s", (_where, name, message) => {
    const thrown = Object.assign(new Error(message), { name });
    const timeIsUp = new DOMException("Time is up", "TimeoutError");
    expect(codeFor(thrown, AbortSignal.abort(timeIsUp))).toBe(
      "request.timeout",
    );
    expect(codeFor(thrown, AbortSignal.abort())).toBe("request.cancelled");
  });

  it("goes by the error when the signal stopped nothing", () => {
    const { signal } = new AbortController();
    const lost = new TypeError("Failed to fetch");
    expect(codeFor(lost, signal)).toBe("net.unreachable");
  });
});

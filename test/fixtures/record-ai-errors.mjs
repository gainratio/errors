// Records what today's AI libraries throw. ai-errors.jsonl is what it printed: the
// versions, then one error per line.
//
// Run it again when a library changes its words. This repo does not install those
// libraries, so copy this file into an empty folder and run it there:
//
//   npm init -y
//   npm install @anthropic-ai/sdk openai ai @ai-sdk/anthropic @ai-sdk/openai
//   node record-ai-errors.mjs > <this repo>/test/fixtures/ai-errors.jsonl
//
// Nothing goes online. A small server on this machine stands in for the AI services:
// it sends the errors they are known for, drops the connection, or never answers.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import Anthropic from "@anthropic-ai/sdk";
import { generateText } from "ai";
import OpenAI from "openai";

const TIME_LIMIT_MS = 5000; // well past a slow answer from this machine
const CANCEL_AFTER_MS = 100;
const JSON_HEADERS = { "content-type": "application/json" };
const PAGE_HEADERS = { "content-type": "text/html" };
const login = { apiKey: "made-up" };
const messages = [{ role: "user", content: "hi" }];

const claudeSays = (status, type, message) => [
  status,
  { type: "error", error: { type, message } },
];
const openaiSays = (status, type, code, message) => [
  status,
  { error: { message, type, param: null, code } },
];

/** From something in between, such as a proxy. The page's script says "timeout". */
const webPage = (status, title) => [
  status,
  `<!doctype html><title>${title}</title><script>setTimeout(reload, 5000)</script>`,
];
const PAGES = {
  "sign-in page": webPage(401, "Please sign in"),
  "wrong address": webPage(404, "Page not found"),
};

/** What each service answers when it has something to say. */
const ANSWERS = {
  anthropic: {
    "out of credit": claudeSays(
      400,
      "invalid_request_error",
      "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
    ),
    "too many requests": claudeSays(429, "rate_limit_error", "Slow down"),
    "server error": claudeSays(529, "overloaded_error", "Overloaded"),
    "session ended": claudeSays(
      401,
      "authentication_error",
      "Session timeout. Please sign in again.",
    ),
    "bad setting": claudeSays(
      400,
      "invalid_request_error",
      "timeout: Input should be a valid number",
    ),
    ...PAGES,
  },
  openai: {
    "out of credit": openaiSays(
      429,
      "insufficient_quota",
      "insufficient_quota",
      "You exceeded your current quota, please check your plan and billing details.",
    ),
    "too many requests": openaiSays(
      429,
      "requests",
      "rate_limit_exceeded",
      "Rate limit reached",
    ),
    "server error": openaiSays(500, "server_error", null, "Server error"),
    "session ended": openaiSays(
      401,
      "invalid_request_error",
      null,
      "Session timeout. Please sign in again.",
    ),
    "bad setting": openaiSays(
      400,
      "invalid_request_error",
      null,
      "timeout must be a number",
    ),
    ...PAGES,
  },
};

/** Sends one request with each library. The model name says what goes wrong. */
const LIBRARIES = {
  "@anthropic-ai/sdk": ({ url, model, cancel }) =>
    new Anthropic({
      ...login,
      baseURL: `${url}/anthropic`,
      timeout: TIME_LIMIT_MS,
      maxRetries: 0,
    }).messages.create({ model, messages, max_tokens: 1 }, { signal: cancel }),
  openai: ({ url, model, cancel }) =>
    new OpenAI({
      ...login,
      baseURL: `${url}/openai`,
      timeout: TIME_LIMIT_MS,
      maxRetries: 0,
    }).chat.completions.create({ model, messages }, { signal: cancel }),
  "ai, @ai-sdk/anthropic": ({ url, model, cancel, limit }) =>
    generateText({
      model: createAnthropic({ ...login, baseURL: `${url}/anthropic` })(model),
      messages,
      abortSignal: cancel ?? limit,
    }),
  "ai, @ai-sdk/openai": ({ url, model, cancel, limit }) =>
    generateText({
      model: createOpenAI({ ...login, baseURL: `${url}/openai` }).chat(model),
      messages,
      abortSignal: cancel ?? limit,
    }),
  fetch: async ({ url, model, cancel, limit }) => {
    const body = JSON.stringify({ model });
    const signal = cancel ?? limit;
    const response = await fetch(`${url}/openai`, {
      method: "POST",
      body,
      signal,
    });
    return response.ok ? response.json() : undefined;
  },
};

const server = createServer(async (request, response) => {
  const { model } = JSON.parse(
    Buffer.concat(await request.toArray()).toString(),
  );
  const answer = ANSWERS[request.url.split("/")[1]][model];
  if (answer) {
    const [status, body] = answer;
    if (typeof body === "string")
      response.writeHead(status, PAGE_HEADERS).end(body);
    else response.writeHead(status, JSON_HEADERS).end(JSON.stringify(body));
  } else if (model === "dropped") {
    request.socket.destroy();
  } else if (model === "dropped halfway") {
    response.writeHead(200, JSON_HEADERS).write('{"id":');
    setTimeout(() => request.socket.destroy(), CANCEL_AFTER_MS);
  } // "timed out" and "cancelled" never get an answer.
});

const listen = (on) =>
  new Promise((ready) => {
    on.listen(0, "127.0.0.1", () =>
      ready(`http://127.0.0.1:${on.address().port}`),
    );
  });

const WENT_WRONG = [
  ...Object.keys(ANSWERS.openai),
  "could not connect",
  "dropped",
  "dropped halfway",
  "timed out",
  "cancelled",
];

const up = await listen(server);
const closed = createServer();
const down = await listen(closed);
closed.close();

function settingsFor(model) {
  const settings = { url: model === "could not connect" ? down : up, model };
  if (model === "timed out")
    settings.limit = AbortSignal.timeout(TIME_LIMIT_MS);
  if (model === "cancelled") {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), CANCEL_AFTER_MS);
    settings.cancel = stop.signal;
  }
  return settings;
}

const KEPT = [
  "name",
  "status",
  "statusCode",
  "type",
  "code",
  "message",
  "data",
];
function fieldsOf(error) {
  const kept = KEPT.filter((key) => error[key] != null);
  const fields = Object.fromEntries(kept.map((key) => [key, error[key]]));
  return error.lastError
    ? { ...fields, lastError: fieldsOf(error.lastError) }
    : fields;
}

const runs = Object.entries(LIBRARIES).flatMap(([library, send]) =>
  WENT_WRONG.map((happened) =>
    send(settingsFor(happened)).then(
      () => undefined, // fetch does not throw for an answer such as 429
      (error) => ({ library, happened, error: fieldsOf(error) }),
    ),
  ),
);
const errors = (await Promise.all(runs)).filter(Boolean);
server.closeAllConnections();
server.close();

const versionOf = (name) =>
  JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")).version;
const names = new Set(
  Object.keys(LIBRARIES).flatMap((library) => library.split(", ")),
);
names.delete("fetch");
const versions = { node: process.versions.node };
for (const name of names) versions[name] = versionOf(name);

for (const line of [versions, ...errors]) {
  // The port is different every time.
  console.log(JSON.stringify(line).replaceAll(/(127\.0\.0\.1):\d+/g, "$1"));
}

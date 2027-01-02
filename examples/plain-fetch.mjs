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

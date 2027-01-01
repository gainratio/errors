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

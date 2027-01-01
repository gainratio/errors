import {
  aiPack,
  corePack,
  defineErrorsWith,
  errorTextOf,
} from "@gainratio/errors";

const outOfCredits = aiPack["ai.provider.out_of_credits"];
const unreachable = corePack["net.unreachable"];

const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    ...aiPack,
    "ai.provider.out_of_credits": {
      ...outOfCredits,
      // 1. Your own sentence, for people who can't add credits themselves.
      en: "Our AI helper is unavailable right now. Please try again later.",
      // 2. OpenAI sends 429 for this, the same number as "too many requests".
      match: (failure) =>
        failure?.type === "insufficient_quota" ||
        failure?.code === "credit_balance_exhausted",
    },
    "net.unreachable": {
      ...unreachable,
      // 3. Node and the AI libraries have their own words for a lost connection.
      match: (failure) =>
        unreachable.match(failure) ||
        /fetch failed|connection error/i.test(errorTextOf(failure)),
    },
  },
);

const failures = [
  { status: 402 }, // out of credit, from OpenRouter, DeepSeek or Anthropic
  { status: 429, type: "insufficient_quota" }, // out of credit, from OpenAI
  { status: 429 }, // really too many requests
  new TypeError("fetch failed"), // the connection dropped, in Node
];

for (const failure of failures) {
  const code = errors.classify(failure);
  console.log(code.padEnd(28), errors.describe(code));
}

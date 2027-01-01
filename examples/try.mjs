import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

// Start from two ready-made lists: everyday errors, and errors from AI services.
const errors = defineErrorsWith({}, corePack, aiPack);

// Four failures, the way they really reach your code.
const failures = [
  { status: 402 }, // the AI service said "Payment Required"
  { status: 429 }, // "Too Many Requests"
  new TypeError("Failed to fetch"), // the network dropped
  { status: 418 }, // something nobody planned for
];

for (const failure of failures) {
  const code = errors.classify(failure);
  console.log(code.padEnd(28), errors.describe(code));
}

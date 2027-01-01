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

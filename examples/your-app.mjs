import { aiPack, corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith(
  {},
  {
    ...corePack,
    ...aiPack,
    "ai.provider.out_of_credits": {
      ...aiPack["ai.provider.out_of_credits"],
      // Your own sentence, for people who can't add credits themselves.
      en: "Our AI helper is unavailable right now. Please try again later.",
    },
  },
);

const code = errors.classify({ status: 402 }); // the AI account has no credit

console.log(code);
console.log(errors.describe(code));

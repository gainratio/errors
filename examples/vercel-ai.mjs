import { errors } from "./your-app.mjs";

/** The code for an error from the Vercel AI SDK. */
export function codeFor(error) {
  // It tries three times, then puts the real error in lastError.
  const real = error.lastError ?? error;
  return errors.classify({
    name: real.name,
    status: real.statusCode,
    type: real.data?.error?.type,
    message: real.message,
  });
}

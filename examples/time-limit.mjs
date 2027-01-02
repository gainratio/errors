import { corePack, defineErrorsWith } from "@gainratio/errors";

const errors = defineErrorsWith({}, corePack);

/** The code for an error from a request. `signal` is the one you gave that request. */
export function codeFor(error, signal) {
  return errors.classify(signal.aborted ? signal.reason : error);
}

// In your app, signal is AbortSignal.timeout(5000), and fetch(url, { signal }) throws
// the error. This is how the two look in Safari when the time is up.
const signal = AbortSignal.abort(new DOMException("Time's up", "TimeoutError"));
const error = new DOMException("Fetch is aborted", "AbortError");

console.log(errors.classify(error)); // the error alone
console.log(codeFor(error, signal)); // the error and its signal

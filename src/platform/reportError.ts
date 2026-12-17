import { Effect } from "effect";

// Workers Issues records a failure, with its stack, when the console receives
// an Error. Effect's errors print through their toJSON, which drops the stack,
// so every Error is logged as a native copy. Effect.logError would log the
// structured logger's JSON instead.
const toNativeError = (error: Error): Error => {
  const options = "cause" in error ? { cause: error.cause } : undefined;
  const copy =
    error instanceof AggregateError
      ? new AggregateError(error.errors, error.message, options)
      : new Error(error.message, options);
  copy.name = error.name;
  copy.stack = error.stack;
  return copy;
};

export const logError = (error: unknown): void => {
  console.error(error instanceof Error ? toNativeError(error) : error);
};

export const reportError = (error: unknown) => Effect.sync(() => logError(error));

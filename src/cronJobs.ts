import { Cause, Effect, Exit } from "effect";

// Every job runs to completion even when another fails, and each failure is
// reported under its job name so concurrent failures are not hidden. The
// AggregateError keeps the shape Sentry's linkedErrorsIntegration follows.
export const runCronJobs = <R = never>(
  jobs: Record<string, Effect.Effect<unknown, Error, R>>,
): Effect.Effect<void, AggregateError, R> =>
  Effect.gen(function* () {
    const entries = Object.entries(jobs);
    const exits = yield* Effect.forEach(
      entries,
      ([name, job]) => Effect.exit(job.pipe(Effect.withSpan(`cron.${name}`))),
      { concurrency: "unbounded" },
    );
    const errors = exits.flatMap((exit, index) =>
      Exit.isFailure(exit)
        ? [new Error(`${entries[index][0]} failed`, { cause: Cause.squash(exit.cause) })]
        : [],
    );
    if (errors.length > 0) {
      return yield* Effect.fail(new AggregateError(errors, `${errors.length} cron job(s) failed`));
    }
  });

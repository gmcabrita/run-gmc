import { Cause, Effect, Exit } from "effect";
import { reportError } from "@platform/reportError";

// Every job runs to completion even when another fails. Each failure is
// logged on its own under its job name, so Workers Issues sees each job's
// failure with its own message, not only inside the run's AggregateError.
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
      yield* Effect.forEach(errors, reportError, { discard: true });
      return yield* Effect.fail(new AggregateError(errors, `${errors.length} cron job(s) failed`));
    }
  });

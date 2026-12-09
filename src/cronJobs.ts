// Every job runs to completion even when another fails, and each failure is
// reported under its job name so concurrent failures are not hidden.
export async function runCronJobs(jobs: Record<string, Promise<unknown>>): Promise<void> {
  const entries = Object.entries(jobs);
  const results = await Promise.allSettled(entries.map(([, job]) => job));
  const errors = results.flatMap((result, index) =>
    result.status === "rejected"
      ? [new Error(`${entries[index][0]} failed`, { cause: result.reason })]
      : [],
  );
  if (errors.length > 0) {
    throw new AggregateError(errors, `${errors.length} cron job(s) failed`);
  }
}

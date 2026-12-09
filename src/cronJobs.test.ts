import { describe, expect, it } from "vitest";
import { runCronJobs } from "./cronJobs";

async function aggregateRejectionOf(promise: Promise<unknown>): Promise<AggregateError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AggregateError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the promise to reject");
}

describe("runCronJobs", () => {
  it("resolves when every job succeeds", async () => {
    await expect(runCronJobs({ a: Promise.resolve(1), b: Promise.resolve(2) })).resolves.toBe(
      undefined,
    );
  });

  it("waits for every job and reports each failure by name with its original error", async () => {
    const bolError = new Error("bol down");
    const nosError = new Error("nos down");
    let slowJobFinished = false;
    const slowJob = (async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
      slowJobFinished = true;
    })();

    const error = await aggregateRejectionOf(
      runCronJobs({
        bol: Promise.reject(bolError),
        nos: Promise.reject(nosError),
        slow: slowJob,
      }),
    );

    expect(slowJobFinished).toBe(true);
    expect(error.errors).toEqual([
      new Error("bol failed", { cause: bolError }),
      new Error("nos failed", { cause: nosError }),
    ]);
    expect(
      error.errors.map((failure: unknown) =>
        failure instanceof Error ? failure.cause : undefined,
      ),
    ).toEqual([bolError, nosError]);
  });
});

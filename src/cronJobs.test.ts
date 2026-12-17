import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { afterEach, vi } from "vitest";
import { TestClock } from "effect/testing";
import { runCronJobs } from "./cronJobs";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("runCronJobs", () => {
  it.effect("succeeds when every job succeeds", () =>
    Effect.gen(function* () {
      const ran: Array<string> = [];
      yield* runCronJobs({
        a: Effect.sync(() => ran.push("a")),
        b: Effect.sync(() => ran.push("b")),
      });

      assert.deepStrictEqual(ran.toSorted(), ["a", "b"]);
    }),
  );

  it.effect("logs each failed job on its own, by name", () =>
    Effect.gen(function* () {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const bolError = new Error("bol down");
      const nosError = new Error("nos down");

      yield* runCronJobs({
        bol: Effect.fail(bolError),
        nos: Effect.fail(nosError),
        ok: Effect.void,
      }).pipe(Effect.ignore);

      assert.deepStrictEqual(
        consoleError.mock.calls.map(([error]: Array<unknown>) =>
          error instanceof Error ? [error.message, error.cause] : error,
        ),
        [
          ["bol failed", bolError],
          ["nos failed", nosError],
        ],
      );
    }),
  );

  it.effect("waits for every job and reports each failure by name with its original error", () =>
    Effect.gen(function* () {
      const bolError = new Error("bol down");
      const nosError = new Error("nos down");
      let slowJobFinished = false;
      const slow = Effect.sleep("10 millis").pipe(
        Effect.andThen(
          Effect.sync(() => {
            slowJobFinished = true;
          }),
        ),
      );

      const fiber = yield* runCronJobs({
        bol: Effect.fail(bolError),
        nos: Effect.die(nosError),
        slow,
      }).pipe(Effect.flip, Effect.forkChild);
      yield* TestClock.adjust("10 millis");
      const error = yield* Fiber.join(fiber);

      assert.isTrue(slowJobFinished);
      assert.instanceOf(error, AggregateError);
      assert.deepStrictEqual(
        error.errors.map((failure: Error) => [failure.message, failure.cause]),
        [
          ["bol failed", bolError],
          ["nos failed", nosError],
        ],
      );
    }),
  );
});

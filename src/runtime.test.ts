import { afterEach, describe, expect, it, vi } from "vitest";
import { Effect } from "effect";
import { ConsoleErrorReporterLayer } from "./runtime";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ConsoleErrorReporterLayer", () => {
  it("reports the original failure, keeping the errors of an AggregateError", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new AggregateError([new Error("a failed"), new Error("b failed")], "2 failed");

    await Effect.runPromiseExit(
      Effect.fail(failure).pipe(
        Effect.withErrorReporting,
        Effect.provide(ConsoleErrorReporterLayer),
      ),
    );

    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls[0][0]).toBe(failure);
  });

  it("does not report interruptions", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    await Effect.runPromiseExit(
      Effect.interrupt.pipe(Effect.withErrorReporting, Effect.provide(ConsoleErrorReporterLayer)),
    );

    expect(consoleError).not.toHaveBeenCalled();
  });
});

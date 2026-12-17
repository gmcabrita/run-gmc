import { inspect } from "node:util";
import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportError } from "./reportError";

class ScraperError extends Schema.TaggedError<ScraperError, { readonly brand: unique symbol }>()(
  "ScraperError",
  {
    message: Schema.String,
  },
) {}

afterEach(() => {
  vi.restoreAllMocks();
});

const logged = async (error: unknown) => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  await Effect.runPromise(reportError(error));
  expect(consoleError).toHaveBeenCalledTimes(1);
  const value: unknown = consoleError.mock.calls[0][0];
  return value;
};

describe("reportError", () => {
  it("logs an Effect error with its name, message, and stack", async () => {
    const error = new ScraperError({ message: "layout changed" });
    const firstFrame = error.stack!.split("\n")[1].trim();

    const output = inspect(await logged(error));

    expect(output).toContain("ScraperError");
    expect(output).toContain("layout changed");
    expect(output).toContain(firstFrame);
  });

  it("keeps the errors and the cause of an AggregateError", async () => {
    const jobs = [new Error("a failed"), new Error("b failed")];
    const cause = new Error("root cause");

    const value = await logged(new AggregateError(jobs, "2 failed", { cause }));

    expect(value).toBeInstanceOf(AggregateError);
    expect(value).toEqual(expect.objectContaining({ cause, errors: jobs, message: "2 failed" }));
  });

  it("logs values that are not errors as they are", async () => {
    expect(await logged("plain failure")).toBe("plain failure");
  });
});

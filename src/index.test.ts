import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "./index";

describe("scheduled handler", () => {
  it("fails a cron without a job, so the invocation shows as failed", async () => {
    const controller: ScheduledController = {
      cron: "7 7 * * *",
      noRetry: () => {},
      scheduledTime: Date.now(),
    };

    await expect(worker.scheduled(controller, env)).rejects.toThrow('No job for cron "7 7 * * *"');
  });
});

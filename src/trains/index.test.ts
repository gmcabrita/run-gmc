import { afterEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../testing";
import { getInfraestruturasJson } from "./index";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getInfraestruturasJson", () => {
  it("returns the upstream JSON whatever its status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ error: "x" }, { status: 500 }));

    await expect(runTest(getInfraestruturasJson("estacoes"))).resolves.toEqual({ error: "x" });
  });

  it("fails on an empty body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(""));

    await expect(runTest(getInfraestruturasJson("estacoes"))).rejects.toMatchObject({
      _tag: "HttpClientError",
      reason: { _tag: "DecodeError" },
    });
  });
});

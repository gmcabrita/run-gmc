import { Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTestLayer, runTest } from "../testing";
import {
  buildListMembersUrl,
  createTextListSource,
  createXListMembersSource,
  nobotsSource,
  parseListMembersPage,
  UNAVAILABLE_LIST_MESSAGE,
} from "./blocklistSources";
import { parseScreenName, parseUserId } from "./blocklist";
import type { BlocklistSource } from "./blocklist";
import { XListMembersResponseSchema } from "./schemas";
import firstPage from "./__fixtures__/list-members-page.json";
import lastPage from "./__fixtures__/list-members-last-page.json";

const testLayer = makeTestLayer({ X_BEARER: "bearer", X_COOKIE: "ct0=csrf; auth_token=token" });

const fetchTargets = (source: BlocklistSource) => runTest(source.fetchTargets, testLayer);
const parseListMembersResponse = Schema.decodeUnknownSync(XListMembersResponseSchema);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createTextListSource", () => {
  const source = createTextListSource("test", "https://example.com/usernames.txt", parseScreenName);

  it("parses the username list", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("KaiBGR\ngrok\n\n"));
    expect(await fetchTargets(source)).toEqual({
      invalid: [],
      targets: [
        { kind: "screenName", screenName: "kaibgr" },
        { kind: "screenName", screenName: "grok" },
      ],
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(new Request(fetchSpy.mock.calls[0][0]).url).toBe("https://example.com/usernames.txt");
  });

  it("parses a user ID list and reports invalid lines", async () => {
    const idSource = createTextListSource("test", "https://example.com/ids.txt", parseUserId);
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("2111879261669957632\r\nnot-an-id\n"),
    );
    expect(await fetchTargets(idSource)).toEqual({
      invalid: ["not-an-id"],
      targets: [{ kind: "userId", userId: "2111879261669957632" }],
    });
  });

  it("throws on HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 500 }));
    await expect(fetchTargets(source)).rejects.toThrow("HTTP 500");
  });
});

describe("nobotsSource", () => {
  it("keeps suspects with a score of 80 or more", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json([
        { h: "Ultrademic", s: 94 },
        { h: "edge_case", s: 80 },
        { h: "human", s: 79 },
        { h: "bad name", s: 99 },
      ]),
    );
    expect(await fetchTargets(nobotsSource)).toEqual({
      invalid: ["bad name"],
      targets: [
        { kind: "screenName", screenName: "ultrademic" },
        { kind: "screenName", screenName: "edge_case" },
      ],
    });
  });

  it("throws on HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 500 }));
    await expect(fetchTargets(nobotsSource)).rejects.toThrow("HTTP 500");
  });
});

describe("X list members source", () => {
  it("reads user IDs and the bottom cursor", () => {
    expect(parseListMembersPage(parseListMembersResponse(firstPage))).toEqual({
      nextCursor: "0|2117421357531660232",
      userIds: ["2115838373319307264", "2111907862699995136"],
    });
  });

  it("ends on a page with no members", () => {
    expect(parseListMembersPage(parseListMembersResponse(lastPage))).toEqual({
      nextCursor: undefined,
      userIds: [],
    });
  });

  it("puts the list ID and cursor in the variables", () => {
    const url = new URL(buildListMembersUrl("123", "0|1"));
    expect(JSON.parse(url.searchParams.get("variables") ?? "")).toEqual({
      count: 100,
      cursor: "0|1",
      listId: "123",
    });
  });

  it("follows the cursor until a page has no members", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(async () => Response.json(firstPage))
      .mockImplementationOnce(async () => Response.json(lastPage));

    expect(await fetchTargets(createXListMembersSource("123"))).toEqual({
      invalid: [],
      targets: [
        { kind: "userId", userId: "2115838373319307264" },
        { kind: "userId", userId: "2111907862699995136" },
      ],
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(new Request(fetchSpy.mock.calls[1][0]).url);
    expect(JSON.parse(secondUrl.searchParams.get("variables") ?? "").cursor).toBe(
      "0|2117421357531660232",
    );
  });

  it("returns no targets when the list does not exist or is private", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ data: { list: { members_timeline: {} } } }),
    );
    expect(await fetchTargets(createXListMembersSource("123"))).toEqual({
      invalid: [UNAVAILABLE_LIST_MESSAGE],
      targets: [],
    });
  });

  it("throws when a later page has no members timeline", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(async () => Response.json(firstPage))
      .mockImplementationOnce(async () =>
        Response.json({ data: { list: { members_timeline: {} } } }),
      );
    await expect(fetchTargets(createXListMembersSource("123"))).rejects.toThrow(
      "no members timeline on page 2",
    );
  });

  it("throws when the response has no list", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ data: {} }));
    await expect(fetchTargets(createXListMembersSource("123"))).rejects.toSatisfy(
      Schema.isSchemaError,
    );
  });

  it("throws on HTTP errors", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("", { status: 429 }));
    await expect(fetchTargets(createXListMembersSource("123"))).rejects.toThrow("HTTP 429");
  });
});

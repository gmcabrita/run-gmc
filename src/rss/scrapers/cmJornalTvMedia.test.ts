import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../../testing";
import pageOneHtml from "./__fixtures__/cm-jornal-tv-media-page-1.html";
import pageTwoHtml from "./__fixtures__/cm-jornal-tv-media-page-2.html";
import { UpstreamStatusError } from "@platform/http";
import { get, parsePage } from "./cmJornalTvMedia";

const FIRST_PAGE_URL =
  "https://www.cmjornal.pt/tv-media/loadmore?friendlyUrl=tv-media&contentStartIndex=0";
const SECOND_PAGE_URL =
  "https://www.cmjornal.pt/tv-media/loadmore?friendlyUrl=tv-media&urlRefParameters=&contentStartIndex=10&lastContentId=2491168";

function createResponse(html: string) {
  return new Response(html, {
    headers: { "Content-Type": "text/html" },
  });
}

const FALLBACK_SECOND_PAGE_URL =
  "https://www.cmjornal.pt/tv-media/loadmore?friendlyUrl=tv-media&contentStartIndex=10";

function createDisconnectingResponse(html: string) {
  const chunks = [new TextEncoder().encode(html)];
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks.shift();
      if (chunk) {
        controller.enqueue(chunk);
      } else {
        controller.error(new Error("Network connection lost."));
      }
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/html" } });
}

function mockFetch(respond: (url: string) => Response) {
  const fetchCalls: Array<string> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = new Request(input).url;
    fetchCalls.push(url);
    return respond(url);
  });
  return fetchCalls;
}

describe("cmJornalTvMedia scraper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses loadmore entries and next page", async () => {
    const result = await parsePage(pageOneHtml);

    expect(result.entries).toHaveLength(2);
    expect(result.nextPageURL).toBe(SECOND_PAGE_URL);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2026-03-18T19:59:00.000Z"),
      id: "https://www.cmjornal.pt/tv-media/detalhe/story-one",
      imageURL: "https://cdn.cmjornal.pt/images/story-one.jpg",
      link: "https://www.cmjornal.pt/tv-media/detalhe/story-one",
      text: "Lead one",
      title: "Story One",
    });
    expect(result.entries[1]).toEqual({
      datetime: new Date("2026-03-17T13:07:00.000Z"),
      id: "https://www.cmjornal.pt/sociedade/detalhe/story-two",
      imageURL: undefined,
      link: "https://www.cmjornal.pt/sociedade/detalhe/story-two",
      text: 'Story Two "Premium"',
      title: 'Story Two "Premium"',
    });
  });

  it("fetches only the first two loadmore pages", async () => {
    const fetchCalls = mockFetch((url) => {
      if (url === FIRST_PAGE_URL) {
        return createResponse(pageOneHtml);
      }

      if (url === SECOND_PAGE_URL) {
        return createResponse(pageTwoHtml);
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    const result = await runTest(get);

    expect(fetchCalls).toEqual([FIRST_PAGE_URL, SECOND_PAGE_URL]);
    expect(result.id).toBe("https://www.cmjornal.pt/tv-media");
    expect(result.link).toBe("https://www.cmjornal.pt/tv-media");
    expect(result.title).toBe("CM Jornal - TV Media");
    expect(result.description).toBe("CM Jornal TV Media");
    expect(result.language).toBe("pt");
    expect(result.entries.map((entry) => entry.title)).toEqual([
      "Story One",
      'Story Two "Premium"',
      "Story Three",
      "Story Four",
    ]);
    expect(result.entries[2]?.text).toBe("Lead three");
    expect(result.entries[3]?.text).toBe("Story Four");
  });

  it("retries retryable failures while loading a page", async () => {
    let firstPageAttempts = 0;
    const fetchCalls = mockFetch((url) => {
      if (url === FIRST_PAGE_URL) {
        firstPageAttempts += 1;

        if (firstPageAttempts === 1) {
          throw { retryable: true };
        }

        if (firstPageAttempts === 2) {
          throw new Error("Network connection lost.");
        }

        return createResponse(pageOneHtml);
      }

      if (url === SECOND_PAGE_URL) {
        return createResponse(pageTwoHtml);
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    const result = await runTest(get);

    expect(fetchCalls).toEqual([FIRST_PAGE_URL, FIRST_PAGE_URL, FIRST_PAGE_URL, SECOND_PAGE_URL]);
    expect(result.entries).toHaveLength(4);
  });

  it("keeps the entries read before the connection drops mid-body", async () => {
    const firstArticle = pageOneHtml.slice(
      0,
      pageOneHtml.indexOf("</article>") + "</article>".length,
    );
    const fetchCalls = mockFetch((url) => {
      if (url === FIRST_PAGE_URL) {
        return createDisconnectingResponse(firstArticle);
      }

      if (url === FALLBACK_SECOND_PAGE_URL) {
        return createResponse("");
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    const result = await runTest(get);

    expect(fetchCalls).toEqual([
      FIRST_PAGE_URL,
      FIRST_PAGE_URL,
      FIRST_PAGE_URL,
      FALLBACK_SECOND_PAGE_URL,
    ]);
    expect(result.entries).toEqual([
      {
        datetime: new Date("2026-03-18T19:59:00.000Z"),
        id: "https://www.cmjornal.pt/tv-media/detalhe/story-one",
        imageURL: "https://cdn.cmjornal.pt/images/story-one.jpg",
        link: "https://www.cmjornal.pt/tv-media/detalhe/story-one",
        text: "Lead one",
        title: "Story One",
      },
    ]);
  });

  it("does not retry failed responses", async () => {
    const fetchCalls = mockFetch(() => new Response(null, { status: 500 }));

    const error = await runTest(Effect.flip(get));

    expect(fetchCalls).toEqual([FIRST_PAGE_URL]);
    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("CM Jornal request failed: 500");
  });
});

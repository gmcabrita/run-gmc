import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../../testing";
import { AGENDA_LX_KV_KEY, cacheAgendaLx } from "./agendaLx";

const events = [
  {
    categories_name_list: { a: { name: "Cinema" } },
    description: ["<p>Uma sessão.</p>"],
    featured_media_large: "https://www.agendalx.pt/image.jpg",
    id: 101,
    link: "https://www.agendalx.pt/events/event/sessao/",
    StartDate: "2026-05-01",
    string_dates: "1 maio",
    string_times: "21h00",
    subtitle: "Ciclo de verão",
    tags_name_list: { b: { name: "Ar livre" } },
    title: { rendered: "Sessão" },
    venue: { c: { name: "Cinema São Jorge" } },
  },
  {
    id: "102",
    link: "https://www.agendalx.pt/events/event/concerto/",
    subtitle: ["Primeira parte", "Segunda parte"],
    title: { rendered: 42 },
    venue: "invalid",
  },
  { id: 103, title: { rendered: "Sem link" } },
];

describe("cacheAgendaLx", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("caches the events of every category as RSS", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(events));

    const rss2 = await runTest(cacheAgendaLx);

    expect(fetchSpy).toHaveBeenCalledTimes(10);
    expect(new Request(...(fetchSpy.mock.calls[0] ?? [""])).url).toContain(
      "https://www.agendalx.pt/wp-json/agendalx/v1/events?per_page=5000&categories=cinema&",
    );
    expect(await env.RUN_GMC_GENERIC_CACHE_KV.get(AGENDA_LX_KV_KEY)).toBe(rss2);
    expect(rss2.match(/<item>/g)).toHaveLength(2);
    expect(rss2).toContain("<title><![CDATA[Sessão - Ciclo de verão]]></title>");
    expect(rss2).toContain("agendalx-event-101");
    expect(rss2).toContain("<strong>Local:</strong> Cinema São Jorge");
    expect(rss2).toContain("<strong>Categorias:</strong> Cinema");
    expect(rss2).toContain(
      "<title><![CDATA[Untitled Event - Primeira parte - Segunda parte]]></title>",
    );
    expect(rss2).toContain("agendalx-event-102");
    expect(rss2).not.toContain("Sem link");
  });
});

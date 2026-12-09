import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../../testing";
import { parse, sendCinemaxRtpPassatemposEntriesByEmail } from "./cinemaxRtpPassatempos";

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Passatempos Archive - RTP Cinemax</title>
    <link>https://cinemax.rtp.pt/passatempos/</link>
    <description>Um site português com um olhar sobre a actualidade do cinema.</description>
    <language>pt-PT</language>
    <item>
      <title>Antestreia: &#8220;O Dia da Revelação&#8221;</title>
      <link>https://cinemax.rtp.pt/passatempos/antestreia-o-dia-da-revelacao/</link>
      <pubDate>Mon, 01 Jun 2026 11:27:06 +0000</pubDate>
      <guid isPermaLink="false">https://cinemax.rtp.pt/?post_type=passatempos&#038;p=11778</guid>
      <description><![CDATA[<p>SINOPSE</p><p>Como participar.</p>]]></description>
    </item>
    <item>
      <title>[Terminado] Antestreia: &#8220;Mais Forte Que Eu&#8221;</title>
      <link>https://cinemax.rtp.pt/passatempos/antestreia-mais-forte-que-eu/</link>
      <pubDate>Tue, 05 May 2026 12:27:15 +0000</pubDate>
      <guid isPermaLink="false">https://cinemax.rtp.pt/?post_type=passatempos&#038;p=11533</guid>
      <description><![CDATA[<p>Terminado.</p>]]></description>
    </item>
  </channel>
</rss>`;

describe("cinemax RTP passatempos scraper", () => {
  it("parses passatempos from feed", () => {
    const result = parse(xml);

    expect(result.id).toBe("https://cinemax.rtp.pt/passatempos/feed/");
    expect(result.link).toBe("https://cinemax.rtp.pt/passatempos/");
    expect(result.title).toBe("Passatempos Archive - RTP Cinemax");
    expect(result.language).toBe("pt-PT");
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]).toMatchObject({
      id: "https://cinemax.rtp.pt/?post_type=passatempos&p=11778",
      link: "https://cinemax.rtp.pt/passatempos/antestreia-o-dia-da-revelacao/",
      text: "SINOPSE Como participar.",
      title: "Antestreia: “O Dia da Revelação”",
    });
    expect(result.entries[1]?.title).toBe("[Terminado] Antestreia: “Mais Forte Que Eu”");
  });

  it("keeps finished passatempos when all entries are finished", () => {
    const result = parse(
      xml.replace(
        "<title>Antestreia: &#8220;O Dia da Revelação&#8221;</title>",
        "<title>[Terminado] Antestreia: &#8220;O Dia da Revelação&#8221;</title>",
      ),
    );

    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]?.title).toBe("[Terminado] Antestreia: “O Dia da Revelação”");
    expect(result.entries[1]?.title).toBe("[Terminado] Antestreia: “Mais Forte Que Eu”");
  });

  describe("sendCinemaxRtpPassatemposEntriesByEmail", () => {
    const kv = env.RUN_GMC_EMAIL_IDEMPOTENCY_KV;

    beforeEach(async () => {
      const { keys } = await kv.list({ prefix: "cinemax-rtp-passatempos-" });
      await Promise.all(keys.map(({ name }) => kv.delete(name)));
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("emails only unfinished passatempos", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => new Response(xml));

      const data = await runTest(sendCinemaxRtpPassatemposEntriesByEmail);

      expect(new Request(...(fetchSpy.mock.calls[0] ?? [""])).url).toBe(
        "https://cinemax.rtp.pt/passatempos/feed/",
      );
      expect(data.entries).toHaveLength(2);
      const { keys } = await kv.list({ prefix: "cinemax-rtp-passatempos-" });
      expect(keys.map(({ name }) => name)).toEqual([
        "cinemax-rtp-passatempos-https://cinemax.rtp.pt/?post_type=passatempos&p=11778",
      ]);
    });
  });
});

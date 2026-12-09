import { describe, it, expect } from "vitest";
import { parse } from "./agendaLxPdf";
import html from "./__fixtures__/agendalx.html";

describe("agendaLxPdf scraper", () => {
  it("parses PDF links from HTML", () => {
    const result = parse(html, new Date());

    expect(result.id).toBe("https://www.agendalx.pt");
    expect(result.link).toBe("https://www.agendalx.pt");
    expect(result.title).toBe("AgendaLX");
    expect(result.language).toBe("pt");
  });

  it("extracts PDF links", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const result = parse(html, now);

    for (const entry of result.entries) {
      expect(entry.id).toBeTruthy();
      expect(entry.link).toContain(".pdf");
      expect(entry.title).toBeTruthy();
      expect(entry.datetime).toEqual(now);
    }
  });
});

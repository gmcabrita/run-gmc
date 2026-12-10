import { describe, it, expect } from "vitest";
import { parse, parseCardDate } from "./clubeDaCriatividadeNoticias";
import html from "./__fixtures__/clube-da-criatividade-noticias.html";

async function parseFixture() {
  return parse(html);
}

describe("clubeDaCriatividadeNoticias scraper", () => {
  it("parses every news card on the page", async () => {
    const result = await parseFixture();

    expect(result.id).toBe("https://www.clubedacriatividade.pt/lista-de-noticias/");
    expect(result.link).toBe("https://www.clubedacriatividade.pt/lista-de-noticias/");
    expect(result.title).toBe("Clube da Criatividade - Notícias");
    expect(result.language).toBe("pt");
    expect(result.entries).toHaveLength(12);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2026-10-16T00:00:00Z"),
      id: "https://www.clubedacriatividade.pt/noticia/2026-lista-a-liderada-por-judite-mota-e-joao-madeira-candidata-se-a-direcao-do-ccp-para-o-bienio-2026-2028/",
      imageURL: "https://img.bndlyr.com/nr1dxae7lw/_assets/2028_noticias.jpg?fit=fill&w=800",
      link: "https://www.clubedacriatividade.pt/noticia/2026-lista-a-liderada-por-judite-mota-e-joao-madeira-candidata-se-a-direcao-do-ccp-para-o-bienio-2026-2028/",
      text: "O Clube da Criatividade de Portugal realiza, no próximo dia 22 de outubro, as eleições para a Direção e Órgãos Sociais do...",
      title:
        "LISTA A, liderada por Judite Mota e João Madeira, candidata-se à Direção do CCP para o biénio 2026-2028",
    });
  });

  it("decodes HTML entities in titles", async () => {
    const result = await parseFixture();

    expect(result.entries.map((entry) => entry.title)).toContain(
      "Portugal entre os finalistas nos ADCE Student Awards' 26",
    );
  });

  it("gives every entry a date", async () => {
    const result = await parseFixture();

    expect(result.entries.map((entry) => entry.datetime)).toEqual([
      new Date("2026-10-16T00:00:00Z"),
      new Date("2026-10-14T00:00:00Z"),
      new Date("2026-10-13T00:00:00Z"),
      new Date("2026-10-13T00:00:00Z"),
      new Date("2026-10-09T00:00:00Z"),
      new Date("2026-10-09T00:00:00Z"),
      new Date("2026-10-09T00:00:00Z"),
      new Date("2026-10-08T00:00:00Z"),
      new Date("2026-10-07T00:00:00Z"),
      new Date("2026-10-02T00:00:00Z"),
      new Date("2026-09-28T00:00:00Z"),
      new Date("2026-09-25T00:00:00Z"),
    ]);
  });

  it("returns undefined for an unknown month", () => {
    expect(parseCardDate(["1", "Foo", "2026"])).toBeUndefined();
  });
});

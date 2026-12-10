import { describe, it, expect } from "vitest";
import { parse } from "./filmspotEstreias";
import html from "./__fixtures__/filmspot-estreias.html";

describe("filmspotEstreias scraper", () => {
  it("parses movies released up to the max date", async () => {
    const result = await parse(html, "20251231");

    expect(result.id).toBe("https://filmspot.pt/estreias");
    expect(result.link).toBe("https://filmspot.pt/estreias");
    expect(result.title).toBe("filmSPOT – Próximas estreias");
    expect(result.language).toBe("pt");

    expect(result.entries.map((entry) => entry.title)).toEqual([
      "Anaconda",
      "Incendies - A Mulher Que Canta (reposição) (Incendies)",
      "Outro (O.T.H.E.R.)",
      "Spongebob o Filme: À Procura das Calças Quadradas (The SpongeBob Movie: Search for SquarePants)",
    ]);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2025-12-24"),
      id: "https://filmspot.pt/filme/anaconda-1234731/",
      imageURL: "https://filmspot.com.pt/images/filmes/posters/1234731_pt.jpg",
      link: "https://filmspot.pt/filme/anaconda-1234731/",
      text: "<strong>Estreia:</strong> 24 de dezembro de 2025<br><strong>Metadata:</strong> 2025 | Terror, Comédia, Aventura | 99 min<br>Com Paul Rudd, Jack Black, Daniela Melchior<br>Realização Tom Gormican<br>Distribuidor Big Picture<br>",
      title: "Anaconda",
    });
  });

  it("includes every release section when the max date is far away", async () => {
    const result = await parse(html, "99991231");

    expect(result.entries).toHaveLength(86);
    expect(result.entries.at(-1)).toMatchObject({
      datetime: new Date("2026-03-26"),
      link: "https://filmspot.pt/filme/entroncamento-1188761/",
      title: "Entroncamento",
    });
  });
});

import { describe, it, expect } from "vitest";
import { parse } from "./cinecartaz";
import html from "./__fixtures__/cinecartaz.html";

describe("cinecartaz scraper", () => {
  it("parses passatempos from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://cinecartaz.publico.pt/passatempos");
    expect(result.link).toBe("https://cinecartaz.publico.pt/passatempos");
    expect(result.title).toBe("Passatempos | Cinecartaz");
    expect(result.description).toBe("Passatempos | Cinecartaz");
    expect(result.language).toBe("pt");
    expect(result.entries).toEqual([
      {
        id: "https://cinecartaz.publico.pt/passatempos/familia-aluguer-cinemas-24-dezembro-414717",
        imageURL: "https://imagens.publico.pt/imagens.aspx/820152?tp=KM&amp;db=IMAGENS",
        link: "https://cinecartaz.publico.pt/passatempos/familia-aluguer-cinemas-24-dezembro-414717",
        text: "Família de Aluguer | Nos cinemas a 8 de Janeiro",
        title: "Família de Aluguer | Nos cinemas a 8 de Janeiro",
      },
    ]);
  });
});

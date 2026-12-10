import { describe, it, expect } from "vitest";
import { parse } from "./imagensDeMarca";
import json from "./__fixtures__/imagens-de-marca.json";

describe("imagensDeMarca parser", () => {
  it("parses posts from JSON", () => {
    const result = parse(json);

    expect(result.id).toBe("https://www.imagensdemarca.pt/");
    expect(result.link).toBe("https://www.imagensdemarca.pt/");
    expect(result.title).toBe("Imagens de Marca");
    expect(result.language).toBe("pt");
    expect(result.entries).toHaveLength(5);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2025-12-29T00:00:05.000Z"),
      id: "sLRWum9spBgfJYcu",
      imageURL: "https://cdn.bndlyr.com/nb1nraet4m/_assets/emissao.jpg",
      link: "https://www.imagensdemarca.pt/artigo/fechar-o-ano-a-pensar-positivo",
      text: "Fechar o ano a pensar positivo",
      title: "Fechar o ano a pensar positivo",
    });
  });

  it("excludes posts with invalid publication dates", () => {
    const result = parse({
      items: [
        {
          _slug: { all: "invalid-date" },
          _title: { all: "Invalid date" },
          datetime_cB1vB7YcXz: "not-a-date",
          id: "invalid-date",
          image_cHyPyUtO1f: null,
          image_crJeRfSWfz: null,
          image_cSyfYQnEab: null,
        },
      ],
    });

    expect(result.entries).toEqual([]);
  });
});

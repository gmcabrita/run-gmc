import { describe, it, expect } from "vitest";
import { parse } from "./informacaoLisboa";
import json from "./__fixtures__/informacao-lisboa.json";

describe("informacaoLisboa parser", () => {
  it("parses news from JSON", () => {
    const result = parse(json);

    expect(result.id).toBe("https://informacao.lisboa.pt");
    expect(result.link).toBe("https://informacao.lisboa.pt");
    expect(result.title).toBe("Informação Lisboa");
    expect(result.language).toBe("pt");

    expect(result.entries.map(({ datetime, id }) => ({ datetime, id }))).toEqual([
      { datetime: new Date("2025-12-28T04:56:00Z"), id: "6527" },
      { datetime: new Date("2025-12-22T17:26:00Z"), id: "6525" },
      { datetime: new Date("2025-12-19T18:18:00Z"), id: "6524" },
    ]);
    expect(result.entries[0]).toMatchObject({
      link: "https://informacao.lisboa.pt/noticias/detalhe/cerca-de-15-mil-pessoas-correram-a-sao-silvestre-de-lisboa",
      title: "Cerca de 15 mil pessoas correram a São Silvestre de Lisboa",
    });
    expect(result.entries[0]?.text).toMatch(
      /^<strong>Categorias:<\/strong> Desporto<br><p>A competição voltou a trazer .*realizadas em Portugal\.<\/p>$/s,
    );
  });
});

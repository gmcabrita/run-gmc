import { describe, it, expect } from "vitest";
import { parse } from "./informacaoLisboaAgenda";
import json from "./__fixtures__/informacao-lisboa-agenda.json";

describe("informacaoLisboaAgenda parser", () => {
  it("parses events from JSON", () => {
    const result = parse(json);

    expect(result.id).toBe("https://informacao.lisboa.pt");
    expect(result.link).toBe("https://informacao.lisboa.pt");
    expect(result.title).toBe("Informação Lisboa Agenda");
    expect(result.language).toBe("pt");

    expect(result.entries.map((entry) => entry.id)).toEqual(["5", "1682", "1716"]);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2024-02-09T09:00:00Z"),
      id: "5",
      link: "https://informacao.lisboa.pt/agenda/o-que-fazer/feira-da-ladra/",
      text: "<strong>Categorias:</strong> Feiras e Mercados<br>Feira da Ladra<br>De 2024-02-09 09:00:00.000000 a 2029-11-30 18:00:00.000000",
      title: "Feira da Ladra",
    });
    expect(result.entries[1]?.datetime).toEqual(new Date("2024-10-25T14:41:00Z"));
    expect(result.entries[2]).toEqual({
      datetime: new Date("2024-11-02T07:20:00Z"),
      id: "1716",
      link: "https://informacao.lisboa.pt/agenda/o-que-fazer/casa-do-jardim-da-estrela-um-teatro-em-cada-bairro/",
      text: "<strong>Categorias:</strong> Cursos e Oficinas, Desporto, Literatura, Música, Teatro, Passeios e visitas<br>Casa do Jardim da Estrela – Um Teatro em cada Bairro<br>De 2024-11-02 07:20:00.000000 a 2030-01-04 08:20:00.000000",
      title: "Casa do Jardim da Estrela – Um Teatro em cada Bairro",
    });
  });
});

import { Cause, Effect, Exit, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Mailer } from "@email";
import { USERAGENT, consume, decodeHtmlEntities } from "@rss/common";
import { parse as parseCinecartazPassatempos } from "../rss/scrapers/cinecartaz";

const NO_BREAK_SPACE = String.fromCodePoint(0xa0);
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x20_0b);
const CINECARTAZ_PASSATEMPOS_URL = "https://cinecartaz.publico.pt/passatempos";
const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";
// Before the question goes live the description says it "aqui será colocada".
const QUESTION_PLACEHOLDER_PATTERN = /ser[áa]\s+colocad[ao]/i;

export type CinecartazQuestionStatus = {
  description: string;
  posted: boolean;
  title: string;
};

export async function parseCinecartazQuestionPage(html: string): Promise<CinecartazQuestionStatus> {
  let title = "";
  let description = "";

  const rewriter = new HTMLRewriter()
    .on("article.movie-detail .movie-detail__section-title", {
      text(text) {
        title += text.text;
      },
    })
    .on("article.movie-detail .boxed.boxed_border p", {
      element() {
        description += "\n";
      },
    })
    .on("article.movie-detail .boxed.boxed_border br", {
      element() {
        description += "\n";
      },
    })
    .on("article.movie-detail .boxed.boxed_border", {
      text(text) {
        // Line breaks come from <p> and <br>; source newlines are just markup wrapping.
        description += text.text.replaceAll(/\s+/g, " ");
      },
    });

  await consume(rewriter.transform(new Response(html)).body);

  const normalizedDescription = decodeHtmlEntities(description)
    .replaceAll(NO_BREAK_SPACE, " ")
    .replaceAll(ZERO_WIDTH_SPACE, "")
    .split("\n")
    .map((line) => line.replaceAll(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

  // An empty description means the page layout changed or the page is gone,
  // which must not be mistaken for the placeholder having been replaced.
  const posted =
    normalizedDescription.length > 0 &&
    (normalizedDescription.includes("?") ||
      !QUESTION_PLACEHOLDER_PATTERN.test(normalizedDescription));

  return {
    description: normalizedDescription,
    posted,
    title: decodeHtmlEntities(title).replaceAll(/\s+/g, " ").trim(),
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildCinecartazQuestionEmail(url: string, status: CinecartazQuestionStatus) {
  const paragraphs = status.description
    .split("\n")
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("\n");

  return {
    body: `<h2><a href="${escapeHtml(url)}">${escapeHtml(status.title)}</a></h2>\n${paragraphs}`,
    subject: `[Passatempo Cinecartaz] Pergunta publicada: ${status.title}`,
  };
}

export class CinecartazQuestionError extends Schema.TaggedError<
  CinecartazQuestionError,
  { readonly brand: unique symbol }
>()("CinecartazQuestionError", { message: Schema.String }) {}

const fetchCinecartazPage = Effect.fn("cinecartazQuestion.fetchPage")(function* (url: string) {
  const response = yield* HttpClient.get(url, {
    headers: {
      "Content-Type": "text/html",
      "user-agent": USERAGENT,
    },
  });
  if (response.status < 200 || response.status >= 300) {
    return yield* new CinecartazQuestionError({
      message: `Cinecartaz page ${url} returned ${response.status}`,
    });
  }
  return yield* response.text;
});

const checkCinecartazQuestion = Effect.fn("cinecartazQuestion.check")(function* (url: string) {
  const html = yield* fetchCinecartazPage(url);
  const status = yield* Effect.promise(() => parseCinecartazQuestionPage(html));
  let emailed = false;
  if (status.posted) {
    const mailer = yield* Mailer;
    emailed = yield* mailer.sendIdempotent({
      ...buildCinecartazQuestionEmail(url, status),
      idempotencyKey: `cinecartaz-question-${url}`,
      to: NOTIFICATION_EMAIL,
    });
  }
  return { ...status, emailed, url };
});

export const sendCinecartazQuestionsByEmail = Effect.gen(function* () {
  const results: Array<CinecartazQuestionStatus & { emailed: boolean; url: string }> = [];
  const errors: Array<unknown> = [];
  // Watch every passatempo currently listed on the passatempos page.
  const listingHtml = yield* fetchCinecartazPage(CINECARTAZ_PASSATEMPOS_URL);
  const passatempos = yield* Effect.promise(() => parseCinecartazPassatempos(listingHtml));

  for (const { link: url } of passatempos.entries) {
    const exit = yield* Effect.exit(checkCinecartazQuestion(url));
    if (Exit.isSuccess(exit)) {
      results.push(exit.value);
    } else {
      // Check the other passatempos first, then report the failures.
      errors.push(Cause.squash(exit.cause));
    }
  }

  if (errors.length > 0) {
    return yield* Effect.fail(
      new AggregateError(errors, "Some Cinecartaz passatempo checks failed"),
    );
  }

  return results;
}).pipe(Effect.withSpan("cinecartazQuestion.sendQuestionsByEmail"));

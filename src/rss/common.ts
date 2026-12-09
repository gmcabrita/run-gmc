import { Effect, Schema, SchemaTransformation } from "effect";
import type { RSSEntry } from "@rss/types";

// An optional field that decodes to `undefined` when it is `null` or invalid,
// so one malformed field does not drop the whole item.
export const lenientOptional = <S extends Schema.Top>(schema: S) =>
  Schema.optional(
    Schema.NullishOr(schema).pipe(
      Schema.decodeTo(
        Schema.UndefinedOr(Schema.toType(schema)),
        SchemaTransformation.transform<S["Type"] | undefined, S["Type"] | null | undefined>({
          decode: (value) => value ?? undefined,
          encode: (value) => value,
        }),
      ),
      Schema.catchDecoding(() => Effect.succeedSome(undefined)),
    ),
  );

export const USERAGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

// The WhatsApp link preview client. Some bot protections (AWS WAF, DataDome,
// Azure WAF) let link preview bots through when they block browser User-Agents.
export const WHATSAPP_USER_AGENT = "WhatsApp/2.23.20.0";

export function isValidRSSEntry(entry: RSSEntry) {
  return Boolean(entry.id) && Boolean(entry.link) && Boolean(entry.title);
}

const namedHtmlEntities = new Map([
  ["amp", "&"],
  ["apos", "'"],
  ["gt", ">"],
  ["hellip", "…"],
  ["lt", "<"],
  ["nbsp", " "],
  ["quot", '"'],
]);

export function decodeHtmlEntities(value: string) {
  return value.replaceAll(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|hellip);/gi,
    (match, entity: string) => {
      const normalizedEntity = entity.toLowerCase();

      if (normalizedEntity.startsWith("#")) {
        const radix = normalizedEntity.startsWith("#x") ? 16 : 10;
        const digits = normalizedEntity.slice(radix === 16 ? 2 : 1);
        const codePoint = Number.parseInt(digits, radix);
        const isValidCodePoint =
          codePoint > 0 && codePoint <= 0x10_ff_ff && (codePoint < 0xd8_00 || codePoint > 0xdf_ff);

        return isValidCodePoint ? String.fromCodePoint(codePoint) : match;
      }

      return namedHtmlEntities.get(normalizedEntity) ?? match;
    },
  );
}

export function stripInvalidXmlChars(value: string) {
  return Array.from(value)
    .filter((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        codePoint === 0x09 ||
        codePoint === 0x0a ||
        codePoint === 0x0d ||
        (codePoint >= 0x20 && codePoint <= 0xd7_ff) ||
        (codePoint >= 0xe0_00 && codePoint <= 0xff_fd) ||
        (codePoint >= 0x1_00_00 && codePoint <= 0x10_ff_ff)
      );
    })
    .join("");
}

const isBytes = Schema.is(Schema.Uint8Array);

// Runs `rewriter` over a live body and rethrows a failure of that body only after
// the rewriter has handled everything read before it, so callers can keep a
// partial page. Ending the rewritten stream cleanly also keeps workerd from
// reporting the body failure as an unhandled rejection.
export async function rewriteLiveBody(rewriter: HTMLRewriter, response: Response): Promise<void> {
  if (!response.body) {
    throw new Error("Missing response body");
  }

  const reader: ReadableStreamDefaultReader<unknown> = response.body.getReader();
  let failure: { readonly error: unknown } | undefined;
  const source = new ReadableStream<Uint8Array>({
    cancel: (reason) => reader.cancel(reason),
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
        } else if (isBytes(value)) {
          controller.enqueue(value);
        } else {
          throw new TypeError("Response body chunk is not a Uint8Array");
        }
      } catch (error) {
        failure = { error };
        controller.close();
      }
    },
  });

  await consume(rewriter.transform(new Response(source)).body);
  if (failure) {
    throw failure.error;
  }
}

export async function consume(stream: ReadableStream | null) {
  if (!stream) {
    throw new Error("Missing response body");
  }

  const reader = stream.getReader();
  while (true) {
    if ((await reader.read()).done) {
      return;
    }
  }
}

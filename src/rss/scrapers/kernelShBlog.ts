import { Effect, Option, Schema } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.kernel.sh/";
const BLOG_URL = "https://www.kernel.sh/blog";
const TITLE = "Kernel Blog";
const DESCRIPTION = "Engineering Blog for Fast Browser Agents";
const NEXT_DATA_PREFIX = 'self.__next_f.push([1,"';
const POSTS_MARKER = '"posts":';

const KernelPostImageSchema = Schema.Struct({
  asset: Schema.Struct({
    url: Schema.String,
  }),
});
const KernelPostSchema = Schema.Struct({
  excerpt: Schema.optional(Schema.NullOr(Schema.String)).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(undefined)),
  ),
  mainImage: Schema.optional(Schema.Unknown),
  previewImage: Schema.optional(Schema.Unknown),
  publishedAt: Schema.String,
  slug: Schema.Struct({
    current: Schema.String,
  }),
  title: Schema.String,
});
const KernelPostListSchema = Schema.Array(Schema.Unknown);

const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeKernelPostImage = Schema.decodeUnknownOption(KernelPostImageSchema);
const decodeKernelPost = Schema.decodeUnknownOption(KernelPostSchema);
const decodeKernelPostList = Schema.decodeUnknownOption(KernelPostListSchema);

type KernelPost = typeof KernelPostSchema.Type;

function normalizeWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, " ").trim();
}

function parseDate(value: string): Date | undefined {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return date;
}

function parseJsonStringLiteral(content: string): string | undefined {
  return Option.getOrUndefined(decodeString(JSON.parse(`"${content}"`)));
}

function decodeNextDataScripts(html: string): Array<string> {
  const scripts: Array<string> = [];
  let cursor = 0;

  while (cursor < html.length) {
    const start = html.indexOf(NEXT_DATA_PREFIX, cursor);
    if (start === -1) {
      return scripts;
    }

    const contentStart = start + NEXT_DATA_PREFIX.length;
    let contentEnd = contentStart;
    let escaped = false;
    while (contentEnd < html.length) {
      const char = html[contentEnd];
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        break;
      }
      contentEnd += 1;
    }

    if (contentEnd >= html.length) {
      return scripts;
    }

    const decoded = parseJsonStringLiteral(html.slice(contentStart, contentEnd));
    if (decoded) {
      scripts.push(decoded);
    }

    cursor = contentEnd + 1;
  }

  return scripts;
}

function extractBalancedArray(source: string, arrayStart: number): string | undefined {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = arrayStart; index < source.length; index += 1) {
    const char = source[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "[") {
      depth += 1;
      continue;
    }

    if (char === "]") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(arrayStart, index + 1);
      }
    }
  }

  return undefined;
}

function extractPostsJson(source: string): string | undefined {
  const markerIndex = source.indexOf(POSTS_MARKER);
  if (markerIndex === -1) {
    return undefined;
  }

  const arrayStart = source.indexOf("[", markerIndex + POSTS_MARKER.length);
  if (arrayStart === -1) {
    return undefined;
  }

  return extractBalancedArray(source, arrayStart);
}

function parsePost(payload: KernelPost): RSSEntry | undefined {
  if (!payload.title || !payload.publishedAt || !payload.slug.current) {
    return undefined;
  }

  const link = new URL(`/blog/${payload.slug.current}`, BASE_URL).toString();
  const imageURL = decodeKernelPostImage(payload.previewImage).pipe(
    Option.orElse(() => decodeKernelPostImage(payload.mainImage)),
    Option.map((image) => image.asset.url),
    Option.getOrUndefined,
  );
  const datetime = parseDate(payload.publishedAt);
  const entry: RSSEntry = {
    id: link,
    link,
    text: normalizeWhitespace(payload.excerpt ?? ""),
    title: normalizeWhitespace(payload.title),
  };

  if (datetime) {
    entry.datetime = datetime;
  }

  if (imageURL) {
    entry.imageURL = imageURL;
  }

  return entry;
}

function parsePostsJson(json: string): Array<RSSEntry> {
  const posts = Option.getOrElse(decodeKernelPostList(JSON.parse(json)), () => []);

  return posts.flatMap((post) =>
    Option.match(decodeKernelPost(post), {
      onNone: () => [],
      onSome: (decoded) => {
        const entry = parsePost(decoded);
        return entry ? [entry] : [];
      },
    }),
  );
}

function extractEntries(html: string): Array<RSSEntry> {
  return decodeNextDataScripts(html).flatMap((script) => {
    const postsJson = extractPostsJson(script);
    if (!postsJson) {
      return [];
    }

    return parsePostsJson(postsJson);
  });
}

export function parse(html: string): RSSData {
  return {
    description: DESCRIPTION,
    entries: extractEntries(html)
      .filter(isValidRSSEntry)
      .sort((a, b) => {
        const aTime = a.datetime?.getTime() ?? 0;
        const bTime = b.datetime?.getTime() ?? 0;
        return bTime - aTime;
      }),
    id: BLOG_URL,
    language: "en",
    link: BLOG_URL,
    title: TITLE,
  };
}

export const get = Effect.map(
  getText(BLOG_URL, { headers: { accept: "text/html", "user-agent": USERAGENT } }),
  parse,
);

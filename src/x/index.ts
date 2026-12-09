import { Clock, Effect, Option, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Feed } from "feed";
import { XCacheKv } from "@platform/Kv";
import { WorkerEnv } from "@platform/WorkerEnv";
import { stripInvalidXmlChars } from "@rss/common";
import type { FeedItem } from "@types";
import { XRateLimitedError } from "./blocklist";
import {
  XOEmbedResponseSchema,
  XUserByScreenNameResponseSchema,
  XUserTweetsResponseSchema,
} from "./schemas";
import type { XPost, XUserTweetsResponse } from "./schemas";
import { buildXApiHeaders, resolveCredentials } from "./credentials";
import type { XCredentials } from "./credentials";
import { createPrivateProfileNoticeFeed, getTimelineEntries, isProtectedProfile } from "./feed";

const fetchUser = Effect.fn("x.fetchUser")(function* (credentials: XCredentials, userName: string) {
  const response = yield* HttpClient.get(
    `https://x.com/i/api/graphql/QGIw94L0abhuohrr76cSbw/UserByScreenName?variables=%7B%22screen_name%22%3A%22${userName}%22%7D&features=%7B%22hidden_profile_subscriptions_enabled%22%3Atrue%2C%22profile_label_improvements_pcf_label_in_post_enabled%22%3Afalse%2C%22rweb_tipjar_consumption_enabled%22%3Atrue%2C%22responsive_web_graphql_exclude_directive_enabled%22%3Atrue%2C%22verified_phone_label_enabled%22%3Afalse%2C%22subscriptions_verification_info_is_identity_verified_enabled%22%3Atrue%2C%22subscriptions_verification_info_verified_since_enabled%22%3Atrue%2C%22highlights_tweets_tab_ui_enabled%22%3Atrue%2C%22responsive_web_twitter_article_notes_tab_enabled%22%3Atrue%2C%22subscriptions_feature_can_gift_premium%22%3Atrue%2C%22creator_subscriptions_tweet_preview_api_enabled%22%3Atrue%2C%22responsive_web_graphql_skip_user_profile_image_extensions_enabled%22%3Afalse%2C%22responsive_web_graphql_timeline_navigation_enabled%22%3Atrue%7D&fieldToggles=%7B%22withAuxiliaryUserLabels%22%3Afalse%7D`,
    {
      headers: buildXApiHeaders(credentials, {
        "x-client-transaction-id":
          "udHa734ZeSBqnvzPqPG94NSh/3QuYCdvr9Yj/Z8PTCwCb19u+P//mW1AROJoG3Te/pJJsLqVjvexVwSq5cHAhLFUVOJAug",
      }),
    },
  );

  if (response.status === 429) {
    return yield* new XRateLimitedError({ message: "Rate Limited" });
  }

  return yield* HttpClientResponse.schemaBodyJson(XUserByScreenNameResponseSchema)(response);
});

const fetchPosts = Effect.fn("x.fetchPosts")(function* (credentials: XCredentials, userId: string) {
  const response = yield* HttpClient.get(
    `https://x.com/i/api/graphql/1mDAyxlBlMp6uokkzihecQ/UserTweets?variables=%7B%22userId%22%3A%22${userId}%22%2C%22count%22%3A50%2C%22includePromotedContent%22%3Atrue%2C%22withQuickPromoteEligibilityTweetFields%22%3Atrue%2C%22withVoice%22%3Atrue%2C%22withV2Timeline%22%3Atrue%7D&features=%7B%22profile_label_improvements_pcf_label_in_post_enabled%22%3Afalse%2C%22rweb_tipjar_consumption_enabled%22%3Atrue%2C%22responsive_web_graphql_exclude_directive_enabled%22%3Atrue%2C%22verified_phone_label_enabled%22%3Afalse%2C%22creator_subscriptions_tweet_preview_api_enabled%22%3Atrue%2C%22responsive_web_graphql_timeline_navigation_enabled%22%3Atrue%2C%22responsive_web_graphql_skip_user_profile_image_extensions_enabled%22%3Afalse%2C%22premium_content_api_read_enabled%22%3Afalse%2C%22communities_web_enable_tweet_community_results_fetch%22%3Atrue%2C%22c9s_tweet_anatomy_moderator_badge_enabled%22%3Atrue%2C%22responsive_web_grok_analyze_button_fetch_trends_enabled%22%3Afalse%2C%22articles_preview_enabled%22%3Atrue%2C%22responsive_web_edit_tweet_api_enabled%22%3Atrue%2C%22graphql_is_translatable_rweb_tweet_is_translatable_enabled%22%3Atrue%2C%22view_counts_everywhere_api_enabled%22%3Atrue%2C%22longform_notetweets_consumption_enabled%22%3Atrue%2C%22responsive_web_twitter_article_tweet_consumption_enabled%22%3Atrue%2C%22tweet_awards_web_tipping_enabled%22%3Afalse%2C%22creator_subscriptions_quote_tweet_preview_enabled%22%3Afalse%2C%22freedom_of_speech_not_reach_fetch_enabled%22%3Atrue%2C%22standardized_nudges_misinfo%22%3Atrue%2C%22tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled%22%3Atrue%2C%22rweb_video_timestamps_enabled%22%3Atrue%2C%22longform_notetweets_rich_text_read_enabled%22%3Atrue%2C%22longform_notetweets_inline_media_enabled%22%3Atrue%2C%22responsive_web_enhance_cards_enabled%22%3Afalse%7D&fieldToggles=%7B%22withArticlePlainText%22%3Afalse%7D`,
    {
      headers: buildXApiHeaders(credentials),
    },
  );

  if (response.status === 429) {
    return yield* new XRateLimitedError({ message: "Rate Limited" });
  }
  return yield* HttpClientResponse.schemaBodyJson(XUserTweetsResponseSchema)(response);
});

const getEmbed = Effect.fn("x.getEmbed")(function* (postUrl: string) {
  const kv = yield* XCacheKv;
  const cachedHtml = yield* kv.get(postUrl);

  if (Option.isSome(cachedHtml) && cachedHtml.value) {
    return cachedHtml.value;
  }

  const response = yield* HttpClient.get(
    `https://publish.twitter.com/oembed?url=${encodeURIComponent(postUrl)}`,
  );
  const json = yield* HttpClientResponse.schemaBodyJson(XOEmbedResponseSchema)(response);

  yield* kv.put(postUrl, json.html, { expirationTtl: 1_209_600 });

  return json.html;
});

const transformPost = Effect.fn("x.transformPost")(function* (post: XPost | null | undefined) {
  if (post?.legacy && post.core) {
    const postUrl = `https://x.com/${post.core.user_results.result.legacy.screen_name}/status/${post.legacy.id_str}`;

    return {
      author: [
        {
          link: `https://x.com/${post.core.user_results.result.legacy.screen_name}`,
          name: post.core.user_results.result.legacy.name,
        },
      ],
      content: yield* getEmbed(postUrl).pipe(Effect.retry({ times: 1 })),
      date: new Date(post.legacy.created_at),
      id: post.legacy.id_str,
      link: postUrl,
      title: post.legacy.full_text.slice(0, 50) + (post.legacy.full_text.length > 50 ? "..." : ""),
    } satisfies FeedItem;
  }
});

type TimelineEntry = ReturnType<typeof getTimelineEntries>[number];

type TimelineItemContent = ReturnType<typeof getDirectItemContent>;

function getDirectItemContent(entry: TimelineEntry) {
  return entry.content?.itemContent;
}

function getThreadedItemContent(entry: TimelineEntry) {
  return entry.content?.items?.[0]?.item?.itemContent;
}

function getPostFromItemContent(itemContent: TimelineItemContent): XPost | undefined {
  return itemContent?.tweet_results?.result ?? undefined;
}

function isPromotedItem(itemContent: TimelineItemContent): boolean {
  return Boolean(itemContent?.promotedMetadata);
}

function getEntryPosts(entry: TimelineEntry): Array<XPost | undefined> {
  const directItem = getDirectItemContent(entry);
  if (isPromotedItem(directItem)) {
    return [];
  }

  const directPost = getPostFromItemContent(directItem);
  const threadedItem = getThreadedItemContent(entry);
  if (isPromotedItem(threadedItem)) {
    return [directPost];
  }

  return [directPost, getPostFromItemContent(threadedItem)];
}

function getFirstTimelineUser(entries: ReadonlyArray<TimelineEntry>) {
  const firstEntry = entries[0];
  if (!firstEntry) {
    return;
  }
  return getPostFromItemContent(getDirectItemContent(firstEntry))?.core?.user_results.result.legacy;
}

function getXFeedMetadata(userName: string, firstUser: ReturnType<typeof getFirstTimelineUser>) {
  const screenName = firstUser?.screen_name;
  const name = firstUser?.name;
  return {
    authorLink: `https://x.com/${screenName}`,
    authorName: name || "",
    copyrightName: name,
    description: firstUser?.description || userName,
    identityName: name || userName,
    identityUrl: `https://x.com/${screenName || userName}`,
    image: firstUser?.profile_image_url_https ?? undefined,
  };
}

function createXFeed(userName: string, entries: ReadonlyArray<TimelineEntry>, now: Date): Feed {
  const metadata = getXFeedMetadata(userName, getFirstTimelineUser(entries));
  return new Feed({
    author: {
      link: metadata.authorLink,
      name: metadata.authorName,
    },
    copyright: `All rights reserved ${now.getFullYear()}, ${metadata.copyrightName}`,
    description: metadata.description,
    favicon: "https://x.com/favicon.ico",
    generator: "X2RSS",
    id: metadata.identityUrl,
    image: metadata.image,
    language: "en",
    link: metadata.identityUrl,
    title: `X // ${metadata.identityName}`,
    updated: now,
  });
}

const x2Rss = Effect.fn("x.x2Rss")(function* (userName: string, data: XUserTweetsResponse) {
  const entries = getTimelineEntries(data);
  const feed = createXFeed(userName, entries, new Date(yield* Clock.currentTimeMillis));

  for (const entry of entries) {
    for (const candidate of getEntryPosts(entry)) {
      const post = yield* transformPost(candidate);
      if (post) {
        feed.addItem(post);
      }
    }
  }

  return feed;
});

const XRssCacheMetadata = Schema.Struct({ expiresAt: Schema.Finite });

export type XRss = {
  maxAgeSeconds: number;
  rss2: string;
};

export const getXRss = Effect.fn("x.getXRss")(function* (userName: string, isPublic: boolean) {
  const kv = yield* XCacheKv;
  const cacheKey = `rss.x:${userName}${isPublic ? ":public" : ""}`;

  const cached = yield* kv.getWithMetadata(cacheKey);
  if (Option.isSome(cached) && cached.value.value) {
    const metadata = Schema.decodeUnknownOption(XRssCacheMetadata)(cached.value.metadata);
    if (Option.isSome(metadata)) {
      const now = yield* Clock.currentTimeMillis;
      const remainingTtl = Math.max(0, Math.floor((metadata.value.expiresAt - now) / 1000));
      return {
        maxAgeSeconds: remainingTtl,
        rss2: stripInvalidXmlChars(cached.value.value),
      } satisfies XRss;
    }
  }

  const maxAge = Math.floor(Math.random() * (2400 - 1200 + 1)) + 1200;
  const credentials = resolveCredentials(yield* WorkerEnv, isPublic);
  const user = yield* fetchUser(credentials, userName);
  const userId = user.data.user.result.rest_id;
  const feed =
    isPublic && isProtectedProfile(user)
      ? createPrivateProfileNoticeFeed(userName)
      : yield* x2Rss(userName, yield* fetchPosts(credentials, userId));
  const rss2 = stripInvalidXmlChars(feed.rss2());

  const now = yield* Clock.currentTimeMillis;
  yield* kv.put(cacheKey, rss2, {
    expirationTtl: maxAge,
    metadata: { expiresAt: now + maxAge * 1000 },
  });

  return { maxAgeSeconds: maxAge, rss2 } satisfies XRss;
});

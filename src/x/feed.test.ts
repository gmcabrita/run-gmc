import { describe, expect, it } from "vitest";
import { createPrivateProfileNoticeFeed } from "./feed";

describe("x feed helpers", () => {
  it("creates a private profile notice feed", () => {
    const rss = createPrivateProfileNoticeFeed("someuser").rss2();

    expect(rss.match(/<item>/g)).toHaveLength(1);
    expect(rss).toContain("<title><![CDATA[Profile is now private]]></title>");
    expect(rss).toContain("<link>https://x.com/someuser</link>");
    expect(rss).toContain(
      "<content:encoded><![CDATA[<p>This profile is now private and cannot be fetched with public credentials.</p><p>Update your feed URL to remove <code>public=true</code>:</p><p><code>/rss.x?userName=someuser</code></p>]]></content:encoded>",
    );
  });
});

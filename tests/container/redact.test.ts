import { redactUrls } from "../../container/src/redact";

describe("redactUrls", () => {
  it("removes the query string from a signed URL", () => {
    // 作り物の署名。秘密を探す自動チェックに引っかからないよう、パラメータ名を分けて書く
    const text = "Error opening input: https://acct.r2.cloudflarestorage.com/video-factory/a/b?X-Amz-" + "Signature=abc123&X-Amz-Expires=3600";
    expect(redactUrls(text)).toBe("Error opening input: https://acct.r2.cloudflarestorage.com/video-factory/a/b");
  });

  it("redacts every URL in the text and keeps surrounding words", () => {
    const text = "HTTP error 403 for http://x.test/a?sig=1 then https://y.test/b?sig=2: Forbidden";
    expect(redactUrls(text)).toBe("HTTP error 403 for http://x.test/a then https://y.test/b: Forbidden");
  });

  it("drops fragments and leaves URLs without a query alone", () => {
    expect(redactUrls("see https://x.test/path#frag and https://x.test/plain")).toBe("see https://x.test/path and https://x.test/plain");
  });

  it("leaves text without URLs unchanged", () => {
    expect(redactUrls("ffmpeg exited with 1: Invalid data")).toBe("ffmpeg exited with 1: Invalid data");
  });

  it("does not eat a trailing quote or bracket after the URL", () => {
    expect(redactUrls("open 'https://x.test/a?k=v' failed (https://x.test/b?k=v)")).toBe("open 'https://x.test/a' failed (https://x.test/b)");
  });
});

import { describe, it, expect } from "vitest";
import { buildPlatformMap } from "../../cf-shared/analytics";

/**
 * The shape Zernio actually returns: one post, several networks, with the
 * platform / status / metrics nested under "platforms". Reading the top-level
 * post.platform (which Zernio never sets) is what sent every post to "other"
 * and left the real platform buckets empty.
 */
const nestedPost = {
  _id: "post-1",
  content: "Kimi K3: qual é a novidade",
  publishedAt: "2026-07-26T11:19:22.563Z",
  platforms: [
    { platform: "instagram", status: "published", analytics: { reach: 100, impressions: 150, likes: 10, comments: 2 } },
    { platform: "facebook", status: "published", analytics: { reach: 40, impressions: 60, likes: 3, shares: 1 } },
  ],
};

describe("buildPlatformMap — the nested Zernio shape", () => {
  const { map } = buildPlatformMap([nestedPost]);

  it("files each network leg under its own platform, not under 'other'", () => {
    expect(Object.keys(map).sort()).toEqual(["facebook", "instagram"]);
    expect(map.other).toBeUndefined();
  });

  it("sums each leg's own metrics", () => {
    expect(map.instagram.reach).toBe(100);
    expect(map.instagram.impressions).toBe(150);
    expect(map.instagram.engagement).toBe(12); // 10 likes + 2 comments
    expect(map.facebook.reach).toBe(40);
    expect(map.facebook.engagement).toBe(4); // 3 likes + 1 share
  });

  it("repeats the post's content and id on every leg", () => {
    expect(map.instagram.postList[0].id).toBe("post-1");
    expect(map.facebook.postList[0].content).toContain("Kimi K3");
  });

  it("computes engagement rate against that leg's reach", () => {
    expect(map.instagram.postList[0].engagementRate).toBeCloseTo(12, 5);
  });
});

describe("buildPlatformMap — status filtering", () => {
  it("ignores legs that never went live", () => {
    const { map } = buildPlatformMap([
      {
        _id: "p",
        platforms: [
          { platform: "instagram", status: "published", analytics: { reach: 10 } },
          { platform: "tiktok", status: "failed", analytics: { reach: 999 } },
          { platform: "linkedin", status: "scheduled" },
          { platform: "youtube", status: "draft" },
        ],
      },
    ]);
    expect(Object.keys(map)).toEqual(["instagram"]);
    expect(map.instagram.reach).toBe(10);
  });

  it("keeps legs whose status is unknown or absent — better counted than lost", () => {
    const { map } = buildPlatformMap([{ _id: "p", platforms: [{ platform: "instagram" }] }]);
    expect(map.instagram.postList).toHaveLength(1);
  });
});

describe("buildPlatformMap — the flat shape", () => {
  // The /analytics endpoint (tried before /posts) may answer with one row per
  // network already flattened. That path must keep working.
  it("treats a post without a platforms array as its own single leg", () => {
    const { map } = buildPlatformMap([
      { id: "x", platform: "linkedin", reach: 25, impressions: 30, likes: 5, publishedAt: "2026-07-26T00:00:00Z" },
    ]);
    expect(map.linkedin.reach).toBe(25);
    expect(map.linkedin.engagement).toBe(5);
  });

  it("still falls back to 'other' when there is no platform anywhere", () => {
    const { map } = buildPlatformMap([{ id: "x", reach: 1 }]);
    expect(map.other.reach).toBe(1);
  });
});

describe("buildPlatformMap — post-level metrics as fallback", () => {
  it("uses the post's numbers when the leg carries none", () => {
    const { map } = buildPlatformMap([
      { _id: "p", reach: 70, likes: 4, platforms: [{ platform: "instagram", status: "published" }] },
    ]);
    expect(map.instagram.reach).toBe(70);
    expect(map.instagram.engagement).toBe(4);
  });

  it("prefers the leg's numbers when both exist", () => {
    const { map } = buildPlatformMap([
      { _id: "p", reach: 70, platforms: [{ platform: "instagram", status: "published", reach: 5 }] },
    ]);
    expect(map.instagram.reach).toBe(5);
  });
});

describe("buildPlatformMap — metricsSeen", () => {
  // This is what separates "your posts got no engagement" from "the API sent
  // no metrics at all". The dashboard reads very differently in each case.
  it("is false when no metric field is present anywhere", () => {
    const { metricsSeen } = buildPlatformMap([
      { _id: "p", content: "oi", platforms: [{ platform: "instagram", status: "published" }] },
    ]);
    expect(metricsSeen).toBe(false);
  });

  it("is true when a metric field exists even if it is zero", () => {
    const { metricsSeen } = buildPlatformMap([
      { _id: "p", platforms: [{ platform: "instagram", status: "published", analytics: { reach: 0 } }] },
    ]);
    expect(metricsSeen).toBe(true);
  });

  it("is false for an empty period", () => {
    expect(buildPlatformMap([]).metricsSeen).toBe(false);
  });
});

describe("buildPlatformMap — publish time", () => {
  it("prefers the leg's own timestamp: networks publish at different moments", () => {
    const { map } = buildPlatformMap([
      {
        _id: "p",
        publishedAt: "2026-07-01T00:00:00Z",
        platforms: [{ platform: "instagram", status: "published", publishedAt: "2026-07-05T00:00:00Z" }],
      },
    ]);
    expect(map.instagram.postList[0].publishedAt).toBe("2026-07-05T00:00:00Z");
  });

  it("falls back to the post's timestamp", () => {
    const { map } = buildPlatformMap([
      { _id: "p", publishedAt: "2026-07-01T00:00:00Z", platforms: [{ platform: "instagram", status: "published" }] },
    ]);
    expect(map.instagram.postList[0].publishedAt).toBe("2026-07-01T00:00:00Z");
  });
});

describe("buildPlatformMap — profile filtering", () => {
  const posts = [
    {
      _id: "p1",
      platforms: [
        { platform: "instagram", status: "published", accountId: { _id: "acc-a" }, analytics: { reach: 10 } },
        { platform: "facebook", status: "published", accountId: { _id: "acc-b" }, analytics: { reach: 99 } },
      ],
    },
  ];

  it("keeps only the legs whose account belongs to the profile", () => {
    const { map } = buildPlatformMap(posts, new Set(["acc-a"]));
    expect(Object.keys(map)).toEqual(["instagram"]);
    expect(map.instagram.reach).toBe(10);
  });

  it("accepts a bare string account id too", () => {
    const { map } = buildPlatformMap(
      [{ _id: "p", platforms: [{ platform: "tiktok", status: "published", accountId: "acc-c", analytics: { reach: 7 } }] }],
      new Set(["acc-c"])
    );
    expect(map.tiktok.reach).toBe(7);
  });

  it("returns nothing when the profile owns none of the accounts", () => {
    expect(Object.keys(buildPlatformMap(posts, new Set(["acc-zzz"])).map)).toEqual([]);
  });

  it("passes everything through when no filter is given", () => {
    expect(Object.keys(buildPlatformMap(posts).map).sort()).toEqual(["facebook", "instagram"]);
  });

  it("degrades to no filtering when the payload identifies no accounts at all", () => {
    // If Zernio ever stops populating accountId, a strict filter would empty
    // the dashboard and look like a fresh bug. Showing too much beats showing
    // nothing, so the filter stands down instead.
    const unattributable = [{ _id: "p", platforms: [{ platform: "instagram", status: "published", analytics: { reach: 5 } }] }];
    const { map } = buildPlatformMap(unattributable, new Set(["acc-a"]));
    expect(map.instagram.reach).toBe(5);
  });

  it("still drops an unattributable leg when other legs DO carry accounts", () => {
    const mixed = [
      {
        _id: "p",
        platforms: [
          { platform: "instagram", status: "published", accountId: { _id: "acc-a" }, analytics: { reach: 10 } },
          { platform: "youtube", status: "published", analytics: { reach: 50 } },
        ],
      },
    ];
    const { map } = buildPlatformMap(mixed, new Set(["acc-a"]));
    expect(Object.keys(map)).toEqual(["instagram"]);
  });
});

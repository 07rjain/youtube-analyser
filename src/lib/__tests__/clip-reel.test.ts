import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  deriveClipsFromCitations,
  evaluateClipPlaybackTick,
  formatClipDuration,
  normalizeClips,
  resolveAutoPlayReel,
  resolveSponsorDuringReel,
} from "../clip-reel";
import { extractCitations } from "../video-chat";
import { answerDemoQuestion, getDemoTranscript } from "../demo";
import type { SponsoredSegment, VideoClip } from "@/types/transcript";

describe("extractCitations", () => {
  it("reproduces the user's exact swarms answer and preserves [07:54-08:25] instead of masking it with [07:54]", () => {
    const answer = `I’ve jumped the video to [07:54] (07:54–08:25), which is the single most important takeaway of the entire talk.

Why this part matters most
1. Swarms amplify whatever pipeline you already have — including slop ([06:41-06:57], [07:54-08:25])
It will bury you in dozens (or even 100+, as Theo notes at 17:21–17:43) of unverified PRs.
Right before he cuts to camera at [07:45-08:10], you can see what earned validation looks like.
2. Real validation requires realistic compute ([05:59-07:54])
3. How it fits into the rest of his swarm playbook
Only swarm "unbound parallelism" ([02:27-02:59]): like hunting runtime optimizations at 04:26–05:27.
Cross-model review & release safety nets ([13:30-17:43], [24:50-26:06]).`;

    const citations = extractCitations(
      answer,
      [{ type: "seek", seconds: 474, reason: "Jump to main takeaway" }],
      1800
    );

    const at754 = citations.find((c) => Math.floor(c.start) === 474);
    assert.ok(at754, "citation at 07:54 should exist");
    assert.equal(at754.end, 505, "07:54 citation should be upgraded to 07:54–08:25 (505s)");

    const clips = deriveClipsFromCitations(citations, { duration: 1800 });
    assert.deepEqual(
      clips.map((c) => [c.start, c.end]),
      [
        [147, 179],   // 02:27-02:59
        [266, 327],   // 04:26-05:27
        [359, 505],   // 05:59-08:25 (merged 05:59-07:54, nested 06:41-06:57, overlapping 07:45-08:10, and 07:54-08:25)
        [810, 1063],  // 13:30-17:43 (absorbed nested 17:21-17:43)
        [1490, 1566], // 24:50-26:06
      ]
    );
  });

  it("drops citations beyond video duration + 5s", () => {
    const citations = extractCitations("See [00:30-00:45] and [99:00-99:30]", [], 120);
    assert.equal(citations.length, 1);
    assert.equal(citations[0].start, 30);
    assert.equal(citations[0].end, 45);
  });
});

describe("normalizeClips", () => {
  it("merges overlapping, nested, and <=2s adjacent clips in chronological mode", () => {
    const clips = normalizeClips(
      [
        { start: 100, end: 120, label: "Clip B" },
        { start: 10, end: 30, label: "Clip A" },
        { start: 31.5, end: 50, label: "Clip A2" }, // 1.5s gap -> merged
        { start: 15, end: 25, label: "Nested inside A" },
        { start: 115, end: 140, label: "Overlaps B" },
      ],
      { duration: 300, preserveOrder: false }
    );

    assert.deepEqual(
      clips.map((c) => [c.start, c.end]),
      [
        [10, 50],
        [100, 140],
      ]
    );
  });

  it("preserves AI priority order while subtracting already-watched overlap", () => {
    const clips = normalizeClips(
      [
        { start: 474, end: 505, label: "Main takeaway" },
        { start: 465, end: 490, label: "Lead-in overlap" }, // 465-474 uncovered, 474-490 already watched!
        { start: 480, end: 495, label: "Fully duplicate" }, // dropped completely
        { start: 147, end: 179, label: "Setup" },
      ],
      { duration: 1800, preserveOrder: true }
    );

    assert.deepEqual(
      clips.map((c) => [c.start, c.end, c.label]),
      [
        [474, 505, "Main takeaway"],
        [465, 474, "Lead-in overlap"],
        [147, 179, "Setup"],
      ]
    );
  });

  it("merges immediately forward-adjacent clips in order-preserving mode", () => {
    const clips = normalizeClips(
      [
        { start: 10, end: 20, label: "Part 1" },
        { start: 21, end: 35, label: "Part 2" },
      ],
      { duration: 120, preserveOrder: true }
    );
    assert.deepEqual(
      clips.map((c) => [c.start, c.end]),
      [[10, 35]]
    );
  });

  it("clamps negative/overflowing ranges, drops reversed/past-EOF clips, and expands tiny clips", () => {
    const clips = normalizeClips(
      [
        { start: -5, end: 8 },
        { start: 50, end: 40 },      // reversed -> dropped
        { start: 99.8, end: 105 },   // starts within 0.5s of EOF -> dropped
        { start: 60, end: 60.8 },    // tiny -> expanded to minClipSeconds (1.5s)
        { start: 90, end: 130 },     // end clamped to 100
      ],
      { duration: 100, preserveOrder: false }
    );

    assert.deepEqual(
      clips.map((c) => [c.start, c.end]),
      [
        [0, 8],
        [60, 61.5],
        [90, 100],
      ]
    );
  });

  it("infers natural turn-based end for standalone point citations while dropping points covered by ranges", () => {
    const turns = [
      { start: 0, end: 10 },
      { start: 10.5, end: 22 },
      { start: 50, end: 68 },
    ];
    const clips = normalizeClips(
      [
        { start: 12 }, // standalone point -> uses turn 10.5..22
        { start: 55, end: 65 },
        { start: 58 }, // covered by 55..65 -> dropped
      ],
      { duration: 120, turns }
    );

    assert.deepEqual(
      clips.map((c) => [c.start, c.end]),
      [
        [12, 22],
        [55, 65],
      ]
    );
  });
});

describe("resolveAutoPlayReel", () => {
  const sponsors: SponsoredSegment[] = [
    { id: "ad_0", start: 900, end: 960, category: "sponsor", summary: "Sponsor break" },
  ];

  it("prefers explicit play_clips tool action", () => {
    const resolved = resolveAutoPlayReel(
      {
        playerActions: [
          {
            type: "play_clips",
            clips: [{ id: "c0", start: 474, end: 505, label: "Main takeaway" }],
            reason: "Most important part",
          },
        ],
      },
      { duration: 1800, sponsoredSegments: sponsors }
    );
    assert.equal(resolved.kind, "reel");
    if (resolved.kind === "reel") {
      assert.equal(resolved.startIndex, 0);
      assert.equal(resolved.clips.length, 1);
      assert.equal(resolved.clips[0].start, 474);
    }
  });

  it("upgrades seek(474) + range citations to a clip reel starting at the matching clip", () => {
    const resolved = resolveAutoPlayReel(
      {
        playerActions: [{ type: "seek", seconds: 474, reason: "Jump to key takeaway" }],
        citations: [
          { start: 147, end: 179, label: "02:27–02:59" },
          { start: 359, end: 505, label: "05:59–08:25" },
          { start: 810, end: 1063, label: "13:30–17:43" },
        ],
      },
      { duration: 1800, sponsoredSegments: sponsors }
    );
    assert.equal(resolved.kind, "reel");
    if (resolved.kind === "reel") {
      assert.equal(resolved.startIndex, 1);
      assert.equal(resolved.clips.length, 3);
    }
  });

  it("keeps plain seek when seeking past a cited sponsor ad (does NOT auto-play the ad)", () => {
    const resolved = resolveAutoPlayReel(
      {
        playerActions: [{ type: "seek", seconds: 961, reason: "Skipped sponsor" }],
        citations: [{ start: 900, end: 960, label: "15:00–16:00" }],
      },
      { duration: 1800, sponsoredSegments: sponsors }
    );
    assert.equal(resolved.kind, "action");
    if (resolved.kind === "action") {
      assert.equal(resolved.action.type, "seek");
      assert.equal(resolved.action.seconds, 961);
    }
  });

  it("respects explicit pause after play_clips", () => {
    const resolved = resolveAutoPlayReel(
      {
        playerActions: [
          { type: "play_clips", clips: [{ id: "c0", start: 10, end: 20 }] },
          { type: "pause", reason: "User asked to pause" },
        ],
      },
      { duration: 120 }
    );
    assert.equal(resolved.kind, "action");
    if (resolved.kind === "action") {
      assert.equal(resolved.action.type, "pause");
    }
  });
});

describe("evaluateClipPlaybackTick (edge cases)", () => {
  const outOfOrderClips: VideoClip[] = [
    { id: "c0", start: 474, end: 505, label: "Main" },
    { id: "c1", start: 147, end: 179, label: "Earlier context" },
  ];

  it("ignores stale pre-seek ticks when jumping backwards to an earlier clip", () => {
    // Just jumped from Clip 0 (end=505) to Clip 1 (147..179). Player still reports 505.1!
    const decision = evaluateClipPlaybackTick({
      clips: outOfOrderClips,
      activeIndex: 1,
      awaitingArrival: {
        clipIndex: 1,
        targetStart: 147,
        targetEnd: 179,
        initiatedAt: 1000,
      },
      currentTime: 505.1,
      isPlaying: true,
      now: 1200,
    });
    assert.deepEqual(decision, { action: "none" });
  });

  it("clears arrival lock once currentTime lands near clip start (including slight keyframe snap before start)", () => {
    const decision = evaluateClipPlaybackTick({
      clips: outOfOrderClips,
      activeIndex: 1,
      awaitingArrival: {
        clipIndex: 1,
        targetStart: 147,
        targetEnd: 179,
        initiatedAt: 1000,
      },
      currentTime: 146.1, // keyframe snapped 0.9s before 147
      isPlaying: true,
      now: 1300,
    });
    assert.deepEqual(decision, { action: "arrived" });
  });

  it("advances to next clip when reaching clip.end - 0.08s, and completes after last clip", () => {
    const advance = evaluateClipPlaybackTick({
      clips: outOfOrderClips,
      activeIndex: 0,
      awaitingArrival: null,
      currentTime: 504.93,
      isPlaying: true,
      now: 2000,
    });
    assert.deepEqual(advance, {
      action: "advance",
      nextIndex: 1,
      targetStart: 147,
    });

    const complete = evaluateClipPlaybackTick({
      clips: outOfOrderClips,
      activeIndex: 1,
      awaitingArrival: null,
      currentTime: 178.95,
      isPlaying: true,
      now: 3000,
    });
    assert.deepEqual(complete, { action: "complete", stopAt: 179 });
  });

  it("does nothing while paused", () => {
    const decision = evaluateClipPlaybackTick({
      clips: outOfOrderClips,
      activeIndex: 0,
      awaitingArrival: null,
      currentTime: 505,
      isPlaying: false,
      now: 2000,
    });
    assert.deepEqual(decision, { action: "none" });
  });
});

describe("resolveSponsorDuringReel", () => {
  const ad: SponsoredSegment = {
    id: "ad_1",
    start: 100,
    end: 130,
    category: "sponsor",
    summary: "Mid-roll ad",
  };

  it("bypasses auto-skip when clip intentionally starts inside the sponsor", () => {
    assert.equal(
      resolveSponsorDuringReel(ad, { id: "c0", start: 102, end: 125 }),
      "bypass"
    );
  });

  it("advances clip instead of seeking past clip end when sponsor runs past clip end", () => {
    assert.equal(
      resolveSponsorDuringReel(ad, { id: "c0", start: 80, end: 115 }),
      "advance_clip"
    );
  });

  it("skips sponsor normally when it sits strictly inside a longer clip", () => {
    assert.equal(
      resolveSponsorDuringReel(ad, { id: "c0", start: 80, end: 160 }),
      "skip"
    );
  });
});

describe("demo multi-clip snapshot question & duration formatting", () => {
  it("returns playable multi-clip reel for 'Play the key moments'", () => {
    const transcript = getDemoTranscript();
    const speakersById = Object.fromEntries(transcript.speakers.map((s) => [s.id, s]));
    const res = answerDemoQuestion("Play the key moments", transcript, speakersById);
    assert.equal(res.clips?.length, 2);
    assert.equal(res.playerActions?.[0].type, "play_clips");
    assert.equal(formatClipDuration(45), "45s");
    assert.equal(formatClipDuration(125), "2m 5s");
    assert.equal(formatClipDuration(3660), "1h 1m");
  });
});

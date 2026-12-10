import type {
  SponsoredSegment,
  TranscriptResponse,
  TranscriptTurn,
  TranscriptWord,
} from "@/types/transcript";
import { buildSpeakerSummaries } from "./youtube";

interface DemoSeed {
  speakerId: string;
  start: number;
  end: number;
  text: string;
}

const DEMO_SEEDS: DemoSeed[] = [
  {
    speakerId: "speaker_1",
    start: 0.4,
    end: 7.4,
    text: "Welcome back everyone. Today we are exploring how Gemini watches YouTube videos directly and turns any discussion into a live transcript.",
  },
  {
    speakerId: "speaker_2",
    start: 7.9,
    end: 15.2,
    text: "What makes this so clean is that Gemini identifies every speaker, syncs the words, and lets you ask questions or build code directly from the video.",
  },
  {
    speakerId: "speaker_1",
    start: 15.6,
    end: 23.0,
    text: "Quick word from today's sponsor, CloudWidget Pro. Use code DEMO20 for twenty percent off your first year of widgets at cloudwidget dot com.",
  },
  {
    speakerId: "speaker_2",
    start: 23.5,
    end: 31.8,
    text: "And back to the core topic! With auto-skip enabled, you jump straight past sponsor reads and ask AI to inspect frames or take over playback anytime.",
  },
];

const DEMO_ADS: SponsoredSegment[] = [
  {
    id: "ad_demo_0",
    start: 15.6,
    end: 23.2,
    category: "sponsor",
    brand: "CloudWidget Pro",
    summary: "Mid-roll sponsor read for CloudWidget Pro (code DEMO20)",
  },
];

export function getDemoTranscript(): TranscriptResponse {
  let wordCounter = 0;

  const turns: TranscriptTurn[] = DEMO_SEEDS.map((seed, idx) => {
    const tokens = seed.text.split(/\s+/).filter(Boolean);
    const weights = tokens.map((t) => Math.max(t.length, 2));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const duration = seed.end - seed.start;
    let cursor = seed.start;

    const words: TranscriptWord[] = tokens.map((token, wi) => {
      const share = (weights[wi] / totalWeight) * duration;
      const wStart = cursor;
      const wEnd = wi === tokens.length - 1 ? seed.end : cursor + share;
      cursor = wEnd;
      return {
        id: `demo_w_${wordCounter++}`,
        text: token,
        start: Math.round(wStart * 1000) / 1000,
        end: Math.round(wEnd * 1000) / 1000,
        speakerId: seed.speakerId,
      };
    });

    return {
      id: `demo_turn_${idx}`,
      speakerId: seed.speakerId,
      start: seed.start,
      end: seed.end,
      words,
    };
  });

  const speakers = buildSpeakerSummaries(turns, {
    speaker_1: { label: "Maya", role: "Host" },
    speaker_2: { label: "Devon", role: "Guest" },
  });

  return {
    videoId: "demo-conversation",
    title: "Interactive Demo: Gemini Synced Conversation + Ad Skip",
    channel: "TubeScript Studio",
    thumbnailUrl: "",
    duration: 32.5,
    model: "demo",
    language: "en",
    transcriptMode: "dialogue",
    speakers,
    turns,
    sponsoredSegments: DEMO_ADS,
  };
}

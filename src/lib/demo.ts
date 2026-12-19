import type {
  ChatMessage,
  SpeakerInfo,
  SponsoredSegment,
  TranscriptResponse,
  TranscriptTurn,
  TranscriptWord,
} from "@/types/transcript";
import { buildSpeakerSummaries, formatTimestamp } from "./youtube";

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
    text: "Start with a real story. Ask someone to walk you through the last time the problem came up.",
  },
  {
    speakerId: "speaker_2",
    start: 7.9,
    end: 15.2,
    text: "Then ask what they tried. If they made a spreadsheet or found a workaround, that tells you where the problem actually hurts.",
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
    text: "Before moving on, ask what happened next. People remember a specific moment better than they can predict what they would do in the future.",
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
    title: "Better interview questions",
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

export const DEMO_QUESTIONS = [
  {
    question: "Play the key moments",
    answer:
      "Here are the core interview tips, skipping the sponsor break:\n\n- [0:07-0:15] **Look for workarounds:** Devon explains that spreadsheets and manual fixes reveal where the problem really hurts.\n- [0:23-0:31] **Follow up on what happened next:** Specific past events are far more reliable than hypothetical predictions.",
    keywords: /\b(important|highlight|highlights|key|moment|moments|summary|summarize|clips?|snapshots?|skip)\b/i,
    turn: 1,
    label: "Key interview tips",
    clips: [
      { id: "demo_clip_0", start: 7.9, end: 15.2, label: "Look for real workarounds" },
      { id: "demo_clip_1", start: 23.5, end: 31.8, label: "Ask what happened next" },
    ],
  },
  {
    question: "How should I start an interview?",
    answer: "Ask for a specific story. Maya suggests **“Walk me through the last time the problem came up.”** It gives you something concrete to follow up on.",
    keywords: /\b(start|opening|begin|story|first)\b/i,
    turn: 0,
    label: "Start with a story",
  },
  {
    question: "What should I ask next?",
    answer: "Ask what they tried. Devon points to spreadsheets and other workarounds as clues that the problem matters.",
    keywords: /\b(workarounds?|spreadsheet|tried|follow.up|next question)\b/i,
    turn: 1,
    label: "Look for workarounds",
  },
  {
    question: "Why ask what happened next?",
    answer: "It keeps the conversation grounded in a real event. People can usually recall a specific moment more easily than they can predict what they would do.",
    keywords: /\b(why|happened|recall|future|remember|predict)\b/i,
    turn: 3,
    label: "Follow the story",
  },
] as const;

export function answerDemoQuestion(
  question: string,
  transcript: TranscriptResponse,
  speakersById: Record<string, SpeakerInfo>
): Pick<ChatMessage, "content" | "citations" | "clips" | "playerActions"> {
  const preset = DEMO_QUESTIONS.find((item) => item.question === question);
  const searchTerms = question.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [];
  const stopWords = new Set(["what", "when", "where", "which", "with", "does", "they", "about", "this", "should", "would", "could", "tell", "mention"]);
  const terms = searchTerms.filter((term) => !stopWords.has(term));
  const directMatch = preset ? undefined : transcript.turns.flatMap((turn) => {
    const match = turn.words.find((word) => terms.some((term) => word.text.toLowerCase().replace(/[^a-z-]/g, "") === term));
    if (!match) return [];
    const score = turn.words.filter((word) => terms.includes(word.text.toLowerCase().replace(/[^a-z-]/g, ""))).length;
    return [{ turn, word: match, score }];
  }).sort((a, b) => b.score - a.score)[0];
  const suggestedAnswer = preset ?? (directMatch ? undefined : DEMO_QUESTIONS.find((item) => item.keywords.test(question)));

  if (suggestedAnswer && "clips" in suggestedAnswer) {
    const clips = suggestedAnswer.clips.map((c) => ({ ...c }));
    return {
      content: suggestedAnswer.answer,
      citations: clips.map((c) => ({
        start: c.start,
        end: c.end,
        label: `${formatTimestamp(c.start)}–${formatTimestamp(c.end)}  ${c.label}`,
      })),
      clips,
      playerActions: [
        {
          type: "play_clips",
          clips,
          reason: "Playing the key interview tips (skipping the sponsor)",
        },
      ],
    };
  }

  const turn = suggestedAnswer ? transcript.turns[suggestedAnswer.turn] : directMatch?.turn;
  const start = directMatch?.word.start ?? turn?.start;
  const speaker = turn ? speakersById[turn.speakerId]?.label ?? "The speaker" : "";
  const answer = suggestedAnswer?.answer ?? (turn
    ? `${speaker} says: “${turn.words.map((word) => word.text).join(" ")}”`
    : "This sample chat can find moments in the interview demo. Try asking about a specific word or topic, or connect Gemini for broader answers.");
  const label = suggestedAnswer?.label ?? (directMatch ? `${speaker} on ${directMatch.word.text.replace(/[^\w-]/g, "")}` : "");
  const clips = turn
    ? [{ id: "demo_clip_0", start: turn.start, end: turn.end, label: label || undefined }]
    : undefined;
  return {
    content: answer,
    citations: start !== undefined ? [{ start, end: turn?.end, label: `${formatTimestamp(start)}  ${label}` }] : undefined,
    clips,
  };
}

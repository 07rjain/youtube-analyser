import type { SpeakerColorKey } from "@/types/transcript";

export interface SpeakerTheme {
  badgeBg: string;
  badgeText: string;
  avatarBg: string;
  avatarText: string;

  activeCardBg: string;
  activeCardBorder: string;

  dot: string;
}

export const SPEAKER_THEMES: Record<SpeakerColorKey, SpeakerTheme> = {
  indigo: {
    badgeBg: "bg-indigo-500/15",
    badgeText: "text-indigo-800",
    avatarBg: "bg-indigo-500/20",
    avatarText: "text-indigo-800",

    activeCardBg: "bg-indigo-500/[0.08]",
    activeCardBorder: "border-indigo-600",

    dot: "bg-indigo-600",
  },
  emerald: {
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-800",
    avatarBg: "bg-emerald-500/20",
    avatarText: "text-emerald-800",

    activeCardBg: "bg-emerald-500/[0.08]",
    activeCardBorder: "border-emerald-600",

    dot: "bg-emerald-600",
  },
  amber: {
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-800",
    avatarBg: "bg-amber-500/20",
    avatarText: "text-amber-800",

    activeCardBg: "bg-amber-500/[0.08]",
    activeCardBorder: "border-amber-600",

    dot: "bg-amber-600",
  },
  rose: {
    badgeBg: "bg-rose-500/15",
    badgeText: "text-rose-800",
    avatarBg: "bg-rose-500/20",
    avatarText: "text-rose-800",

    activeCardBg: "bg-rose-500/[0.08]",
    activeCardBorder: "border-rose-600",

    dot: "bg-rose-600",
  },
  cyan: {
    badgeBg: "bg-cyan-500/15",
    badgeText: "text-cyan-800",
    avatarBg: "bg-cyan-500/20",
    avatarText: "text-cyan-800",

    activeCardBg: "bg-cyan-500/[0.08]",
    activeCardBorder: "border-cyan-600",

    dot: "bg-cyan-600",
  },
  violet: {
    badgeBg: "bg-violet-500/15",
    badgeText: "text-violet-800",
    avatarBg: "bg-violet-500/20",
    avatarText: "text-violet-800",

    activeCardBg: "bg-violet-500/[0.08]",
    activeCardBorder: "border-violet-600",

    dot: "bg-violet-600",
  },
};

export function getSpeakerInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

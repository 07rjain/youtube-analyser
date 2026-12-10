import type { SpeakerColorKey } from "@/types/transcript";

export interface SpeakerTheme {
  badgeBg: string;
  badgeText: string;
  avatarBg: string;
  avatarText: string;
  avatarRing: string;
  activeCardBg: string;
  activeCardBorder: string;
  activeBar: string;
  wordPopBg: string;
  wordPopText: string;
  wordPopShadow: string;
  barFill: string;
  dot: string;
}

export const SPEAKER_THEMES: Record<SpeakerColorKey, SpeakerTheme> = {
  indigo: {
    badgeBg: "bg-indigo-500/15",
    badgeText: "text-indigo-300",
    avatarBg: "bg-indigo-500/20",
    avatarText: "text-indigo-200",
    avatarRing: "ring-indigo-400/50",
    activeCardBg: "bg-indigo-500/[0.08]",
    activeCardBorder: "border-indigo-400/40",
    activeBar: "bg-indigo-400",
    wordPopBg: "bg-indigo-500",
    wordPopText: "text-white",
    wordPopShadow: "shadow-[0_0_16px_rgba(99,102,241,0.55)]",
    barFill: "bg-indigo-400",
    dot: "bg-indigo-400",
  },
  emerald: {
    badgeBg: "bg-emerald-500/15",
    badgeText: "text-emerald-300",
    avatarBg: "bg-emerald-500/20",
    avatarText: "text-emerald-200",
    avatarRing: "ring-emerald-400/50",
    activeCardBg: "bg-emerald-500/[0.08]",
    activeCardBorder: "border-emerald-400/40",
    activeBar: "bg-emerald-400",
    wordPopBg: "bg-emerald-500",
    wordPopText: "text-zinc-950",
    wordPopShadow: "shadow-[0_0_16px_rgba(16,185,129,0.5)]",
    barFill: "bg-emerald-400",
    dot: "bg-emerald-400",
  },
  amber: {
    badgeBg: "bg-amber-500/15",
    badgeText: "text-amber-300",
    avatarBg: "bg-amber-500/20",
    avatarText: "text-amber-200",
    avatarRing: "ring-amber-400/50",
    activeCardBg: "bg-amber-500/[0.08]",
    activeCardBorder: "border-amber-400/40",
    activeBar: "bg-amber-400",
    wordPopBg: "bg-amber-400",
    wordPopText: "text-zinc-950",
    wordPopShadow: "shadow-[0_0_16px_rgba(251,191,36,0.5)]",
    barFill: "bg-amber-400",
    dot: "bg-amber-400",
  },
  rose: {
    badgeBg: "bg-rose-500/15",
    badgeText: "text-rose-300",
    avatarBg: "bg-rose-500/20",
    avatarText: "text-rose-200",
    avatarRing: "ring-rose-400/50",
    activeCardBg: "bg-rose-500/[0.08]",
    activeCardBorder: "border-rose-400/40",
    activeBar: "bg-rose-400",
    wordPopBg: "bg-rose-500",
    wordPopText: "text-white",
    wordPopShadow: "shadow-[0_0_16px_rgba(244,63,94,0.5)]",
    barFill: "bg-rose-400",
    dot: "bg-rose-400",
  },
  cyan: {
    badgeBg: "bg-cyan-500/15",
    badgeText: "text-cyan-300",
    avatarBg: "bg-cyan-500/20",
    avatarText: "text-cyan-200",
    avatarRing: "ring-cyan-400/50",
    activeCardBg: "bg-cyan-500/[0.08]",
    activeCardBorder: "border-cyan-400/40",
    activeBar: "bg-cyan-400",
    wordPopBg: "bg-cyan-400",
    wordPopText: "text-zinc-950",
    wordPopShadow: "shadow-[0_0_16px_rgba(34,211,238,0.5)]",
    barFill: "bg-cyan-400",
    dot: "bg-cyan-400",
  },
  violet: {
    badgeBg: "bg-violet-500/15",
    badgeText: "text-violet-300",
    avatarBg: "bg-violet-500/20",
    avatarText: "text-violet-200",
    avatarRing: "ring-violet-400/50",
    activeCardBg: "bg-violet-500/[0.08]",
    activeCardBorder: "border-violet-400/40",
    activeBar: "bg-violet-400",
    wordPopBg: "bg-violet-500",
    wordPopText: "text-white",
    wordPopShadow: "shadow-[0_0_16px_rgba(139,92,246,0.55)]",
    barFill: "bg-violet-400",
    dot: "bg-violet-400",
  },
};

export function getSpeakerInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

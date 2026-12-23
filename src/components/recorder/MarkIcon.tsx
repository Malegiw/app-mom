import { CircleHelp, Gavel, ListChecks, Star } from "lucide-react";
import type { MarkKind } from "@/lib/types";

const ICONS = { important: Star, decision: Gavel, action: ListChecks, question: CircleHelp } as const;

export function MarkIcon({ kind, size = 16 }: { kind: MarkKind; size?: number }) {
  const Icon = ICONS[kind] ?? Star;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

import { PRIORITY_LABELS, type Priority } from "@/lib/results";

const TONE: Record<Priority, string> = {
  1: "border-vulnerable text-foreground",
  2: "border-hybrid text-foreground",
  3: "border-muted text-foreground",
  4: "border-line text-muted",
};

/** Priority as a number with its meaning in words; colour only reinforces it. */
export function PriorityBadge({ priority, long = false }: { priority: Priority; long?: boolean }) {
  return (
    <span
      className={`inline-flex items-baseline gap-1.5 border-l-2 pl-2 text-sm whitespace-nowrap ${TONE[priority]}`}
    >
      <span className="font-mono">P{priority}</span>
      {long ? (
        <span className="text-muted">{PRIORITY_LABELS[priority]}</span>
      ) : (
        <span className="sr-only">{PRIORITY_LABELS[priority]}</span>
      )}
    </span>
  );
}

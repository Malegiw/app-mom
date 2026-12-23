import { useEffect, useRef, useState } from "react";
import { MARK_KINDS, markLabel, t } from "@/lib/i18n";
import type { MarkKind } from "@/lib/types";
import { MarkIcon } from "./MarkIcon";
import type { Recorder } from "./useRecorder";

/** Four ways to flag this very moment. One tap, no typing, so it can be done while listening. */
export function MarkButtons({ recorder }: { recorder: Recorder }) {
  const [last, setLast] = useState<MarkKind | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function press(kind: MarkKind) {
    void recorder.mark(kind);
    setLast(kind);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLast(null), 1400);
  }

  return (
    <div className="markButtons" role="group" aria-label={t("Tandai momen ini", "Mark this moment")}>
      {MARK_KINDS.map((kind) => (
        <button key={kind} type="button" className="markButton" data-hit={last === kind || undefined} onClick={() => press(kind)}>
          <MarkIcon kind={kind} size={18} />
          <span>{markLabel(kind)}</span>
        </button>
      ))}
      <span className="srOnly" role="status">
        {last ? t(`${markLabel(last)} ditandai`, `${markLabel(last)} marked`) : ""}
      </span>
    </div>
  );
}

import type { ReactNode } from "react";
import { Switch } from "@/components/arc/switch/switch";

export function Section({ id, title, lede, action, children }: { id: string; title: string; lede?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="settingsSection" aria-labelledby={`s-${id}`}>
      <div className="sectionHead">
        <h2 id={`s-${id}`} className="sectionTitle">
          {title}
        </h2>
        {action}
      </div>
      {lede ? <p>{lede}</p> : null}
      {children}
    </section>
  );
}

export function Row({ title, hint, children }: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="optionRow">
      <div className="optionText">
        <strong>{title}</strong>
        {hint ? <p>{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function Toggle({ id, title, hint, checked, onChange }: { id: string; title: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="optionRow keep">
      <div className="optionText">
        <strong id={`set-${id}`}>{title}</strong>
        <p>{hint}</p>
      </div>
      <Switch aria-labelledby={`set-${id}`} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

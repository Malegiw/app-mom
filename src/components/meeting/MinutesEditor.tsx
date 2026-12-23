import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { Input } from "@/components/arc/input/input";
import { Textarea } from "@/components/arc/textarea/textarea";
import { t } from "@/lib/i18n";
import { fromLines, keepTimes, toLines } from "@/lib/minutesEdit";
import type { ActionItem, DiscussionItem, Minutes } from "@/lib/types";

type DraftItem = DiscussionItem & { key: number; pointsText: string };
type DraftAction = ActionItem & { key: number };

let nextKey = 0;
const keyed = <T,>(item: T): T & { key: number } => ({ ...item, key: (nextKey += 1) });

/** Edit every part of the minutes by hand. Lists are typed one item per line, and lines that stay keep their time. */
export function MinutesEditor({ minutes, onSave, onCancel }: { minutes: Minutes; onSave: (minutes: Minutes) => Promise<void>; onCancel: () => void }) {
  const [topic, setTopic] = useState(minutes.topic);
  const [opening, setOpening] = useState(minutes.opening);
  const [objectives, setObjectives] = useState(toLines(minutes.objectives));
  const [discussion, setDiscussion] = useState<DraftItem[]>(() => minutes.discussion.map((item) => keyed({ ...item, pointsText: toLines(item.points) })));
  const [decisions, setDecisions] = useState(toLines(minutes.decisions));
  const [actions, setActions] = useState<DraftAction[]>(() => minutes.actionItems.map(keyed));
  const [questions, setQuestions] = useState(toLines((minutes.openQuestions ?? []).map((item) => item.text)));
  const [summary, setSummary] = useState(minutes.summary);
  const [saving, setSaving] = useState(false);

  const patchDiscussion = (key: number, patch: Partial<DraftItem>) => setDiscussion((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const patchAction = (key: number, patch: Partial<ActionItem>) => setActions((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  async function save() {
    setSaving(true);
    try {
      const newDecisions = fromLines(decisions);
      const before = minutes.openQuestions ?? [];
      const newQuestions = fromLines(questions);
      const questionTimes = keepTimes(
        before.map((item) => item.text),
        before.map((item) => item.at ?? null),
        newQuestions,
      );
      await onSave({
        ...minutes,
        topic: topic.trim(),
        opening: opening.trim(),
        objectives: fromLines(objectives),
        discussion: discussion
          .map(({ key: _key, pointsText, ...item }) => {
            const points = fromLines(pointsText);
            return { ...item, heading: item.heading.trim(), summary: item.summary.trim(), points, pointTimes: keepTimes(item.points, item.pointTimes, points) };
          })
          .filter((item) => item.heading || item.summary || item.points.length > 0),
        decisions: newDecisions,
        decisionTimes: keepTimes(minutes.decisions, minutes.decisionTimes, newDecisions),
        actionItems: actions.map(({ key: _key, ...item }) => ({ ...item, task: item.task.trim(), owner: item.owner.trim(), due: item.due.trim() })).filter((item) => item.task),
        openQuestions: newQuestions.map((text, index) => ({ text, at: questionTimes[index] })),
        summary: summary.trim(),
        generatedAt: minutes.generatedAt || Date.now(),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="stack loose"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <section className="stack" aria-labelledby="e-pembukaan">
        <h2 id="e-pembukaan" className="sectionTitle">
          {t("Pembukaan", "Opening")}
        </h2>
        <Input label={t("Topik rapat", "Topic")} value={topic} onChange={(event) => setTopic(event.target.value)} />
        <Textarea label={t("Pembukaan", "Opening")} rows={3} value={opening} onChange={(event) => setOpening(event.target.value)} />
        <Textarea label={t("Tujuan", "Objectives")} description={t("Satu tujuan per baris", "One objective per line")} rows={4} value={objectives} onChange={(event) => setObjectives(event.target.value)} />
      </section>

      <section className="stack" aria-labelledby="e-isi">
        <div className="sectionHead">
          <h2 id="e-isi" className="sectionTitle">
            {t("Isi pembahasan", "Discussion")}
          </h2>
          <Button type="button" variant="secondary" size="sm" onClick={() => setDiscussion((items) => [...items, keyed({ heading: "", summary: "", points: [], pointsText: "" })])}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Tambah pembahasan", "Add a topic")}
          </Button>
        </div>
        {discussion.length === 0 ? <p className="muted">{t("Belum ada pembahasan.", "No topics yet.")}</p> : null}
        {discussion.map((item, index) => (
          <div key={item.key} className="panel stack">
            <div className="sectionHead">
              <strong>
                {t("Pembahasan", "Topic")} {index + 1}
              </strong>
              <button type="button" className="iconButton danger" onClick={() => setDiscussion((items) => items.filter((other) => other.key !== item.key))} aria-label={t(`Hapus pembahasan ${index + 1}`, `Remove topic ${index + 1}`)}>
                <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <Input label={t("Judul", "Heading")} value={item.heading} onChange={(event) => patchDiscussion(item.key, { heading: event.target.value })} />
            <Textarea label={t("Ringkasan", "Summary")} rows={3} value={item.summary} onChange={(event) => patchDiscussion(item.key, { summary: event.target.value })} />
            <Textarea label={t("Poin penting", "Main points")} description={t("Satu poin per baris", "One point per line")} rows={Math.max(4, Math.min(12, item.points.length + 1))} value={item.pointsText} onChange={(event) => patchDiscussion(item.key, { pointsText: event.target.value })} />
          </div>
        ))}
      </section>

      <section className="stack" aria-labelledby="e-keputusan">
        <h2 id="e-keputusan" className="sectionTitle">
          {t("Keputusan dan pertanyaan", "Decisions and questions")}
        </h2>
        <Textarea label={t("Keputusan", "Decisions")} description={t("Satu keputusan per baris", "One decision per line")} rows={4} value={decisions} onChange={(event) => setDecisions(event.target.value)} />
        <Textarea label={t("Pertanyaan terbuka", "Open questions")} description={t("Satu pertanyaan per baris", "One question per line")} rows={3} value={questions} onChange={(event) => setQuestions(event.target.value)} />
      </section>

      <section className="stack" aria-labelledby="e-tindak">
        <div className="sectionHead">
          <h2 id="e-tindak" className="sectionTitle">
            {t("Tindak lanjut", "Follow-ups")}
          </h2>
          <Button type="button" variant="secondary" size="sm" onClick={() => setActions((items) => [...items, keyed({ task: "", owner: "", due: "" })])}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Tambah tugas", "Add a task")}
          </Button>
        </div>
        {actions.length === 0 ? (
          <p className="muted">{t("Belum ada tindak lanjut.", "No follow-ups yet.")}</p>
        ) : (
          <div className="group">
            {actions.map((item, index) => (
              <div key={item.key} className="attendeeRow tasks">
                <input className="bareInput wide" aria-label={t(`Tugas ${index + 1}`, `Task ${index + 1}`)} placeholder={t("Tugas", "Task")} value={item.task} onChange={(event) => patchAction(item.key, { task: event.target.value })} />
                <input className="bareInput wide" aria-label={t(`Penanggung jawab tugas ${index + 1}`, `Owner of task ${index + 1}`)} placeholder={t("Penanggung jawab", "Owner")} value={item.owner} onChange={(event) => patchAction(item.key, { owner: event.target.value })} />
                <input className="bareInput" aria-label={t(`Tenggat tugas ${index + 1}`, `Due date of task ${index + 1}`)} placeholder={t("Tenggat", "Due")} value={item.due} onChange={(event) => patchAction(item.key, { due: event.target.value })} />
                <button type="button" className="iconButton danger" onClick={() => setActions((items) => items.filter((other) => other.key !== item.key))} aria-label={t(`Hapus tugas ${index + 1}`, `Remove task ${index + 1}`)}>
                  <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="stack" aria-labelledby="e-rangkuman">
        <h2 id="e-rangkuman" className="sectionTitle">
          {t("Rangkuman", "Summary")}
        </h2>
        <Textarea label={t("Rangkuman", "Summary")} rows={5} value={summary} onChange={(event) => setSummary(event.target.value)} />
      </section>

      <div className="formActions">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("Batal", "Cancel")}
        </Button>
        <Button type="submit" className="tone-accent" loading={saving}>
          {t("Simpan notulen", "Save the minutes")}
        </Button>
      </div>
    </form>
  );
}

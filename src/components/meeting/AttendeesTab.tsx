import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { Switch } from "@/components/arc/switch/switch";
import { updateMeeting } from "@/lib/db";
import { t } from "@/lib/i18n";
import { uniqueSpeakers } from "@/lib/transcript";
import { uid, type Attendee, type Meeting } from "@/lib/types";

const isGenericLabel = (name: string) => /^(pembicara|speaker)\s*\d*$/i.test(name.trim());

/** The attendance list. Edits are kept locally while typing and written to storage shortly after. */
export function AttendeesTab({ meeting }: { meeting: Meeting }) {
  const [rows, setRows] = useState<Attendee[]>(meeting.attendees);
  const dirty = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(rows);
  latest.current = rows;

  // Pick up changes made elsewhere, such as names the summary found, unless an edit is still waiting to be saved.
  useEffect(() => {
    if (!dirty.current) setRows(meeting.attendees);
  }, [meeting.attendees]);

  const flush = () => {
    window.clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    void updateMeeting(meeting.id, { attendees: latest.current });
  };
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps

  function change(next: Attendee[]) {
    setRows(next);
    latest.current = next;
    dirty.current = true;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 400);
  }

  const patch = (id: string, value: Partial<Attendee>) => change(rows.map((row) => (row.id === id ? { ...row, ...value } : row)));
  const add = () => change([...rows, { id: uid(), name: "", role: "", org: "", present: true }]);

  const missingSpeakers = useMemo(() => {
    const known = new Set(rows.map((row) => row.name.trim().toLowerCase()));
    return uniqueSpeakers(meeting.segments).filter((name) => !isGenericLabel(name) && !known.has(name.toLowerCase()));
  }, [meeting.segments, rows]);

  const addSpeakers = () => change([...rows, ...missingSpeakers.map((name) => ({ id: uid(), name, role: "", org: "", present: true }))]);

  const present = rows.filter((row) => row.name.trim() && row.present).length;
  const named = rows.filter((row) => row.name.trim()).length;

  if (rows.length === 0) {
    return (
      <EmptyState
        title={t("Daftar hadir masih kosong", "Nobody is listed yet")}
        description={t("Tambahkan peserta satu per satu, atau ambil nama pembicara dari transkrip. Daftar ini masuk ke notulen dan semua ekspor.", "Add people one by one, or take the speakers' names from the transcript. The list goes into the minutes and every export.")}
        action={
          <div className="row" style={{ justifyContent: "center" }}>
            <Button className="tone-accent" onClick={add}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              {t("Tambah peserta", "Add a person")}
            </Button>
            {missingSpeakers.length > 0 ? (
              <Button variant="secondary" onClick={addSpeakers}>
                {t(`Ambil ${missingSpeakers.length} nama dari transkrip`, `Take ${missingSpeakers.length} from the transcript`)}
              </Button>
            ) : null}
          </div>
        }
      />
    );
  }

  return (
    <section className="stack" aria-labelledby="daftar-hadir">
      <div className="sectionHead">
        <div>
          <h2 id="daftar-hadir" className="sectionTitle">
            {t("Daftar hadir", "Attendance")}
          </h2>
          <p className="muted small nums">
            {t(`${present} dari ${named} orang hadir`, `${present} of ${named} present`)}
          </p>
        </div>
        <div className="row">
          {missingSpeakers.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={addSpeakers}>
              <UserPlus size={16} strokeWidth={1.75} aria-hidden="true" />
              {t(`Ambil ${missingSpeakers.length} nama dari transkrip`, `Take ${missingSpeakers.length} from the transcript`)}
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={add}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Tambah peserta", "Add a person")}
          </Button>
        </div>
      </div>

      <div className="group">
        <div className="attendeeRow attendeeHead" aria-hidden="true">
          <span>{t("Nama", "Name")}</span>
          <span>{t("Jabatan atau peran", "Position or role")}</span>
          <span>{t("Instansi", "Organization")}</span>
          <span style={{ minWidth: 128 }}>{t("Kehadiran", "Attendance")}</span>
          <span style={{ width: "var(--control-height-md)" }} />
        </div>
        {rows.map((row, index) => (
          <div key={row.id} className="attendeeRow">
            <input className="bareInput wide" aria-label={t(`Nama peserta ${index + 1}`, `Name of person ${index + 1}`)} placeholder={t("Nama", "Name")} value={row.name} onChange={(event) => patch(row.id, { name: event.target.value })} onBlur={flush} />
            <input className="bareInput wide" aria-label={t(`Jabatan peserta ${index + 1}`, `Role of person ${index + 1}`)} placeholder={t("Jabatan atau peran", "Position or role")} value={row.role} onChange={(event) => patch(row.id, { role: event.target.value })} onBlur={flush} />
            <input className="bareInput wide" aria-label={t(`Instansi peserta ${index + 1}`, `Organization of person ${index + 1}`)} placeholder={t("Instansi", "Organization")} value={row.org} onChange={(event) => patch(row.id, { org: event.target.value })} onBlur={flush} />
            <label className="presence">
              <Switch checked={row.present} onCheckedChange={(checked) => patch(row.id, { present: checked })} aria-label={t(`Kehadiran ${row.name || `peserta ${index + 1}`}`, `Attendance of ${row.name || `person ${index + 1}`}`)} />
              {row.present ? t("Hadir", "Present") : t("Tidak hadir", "Absent")}
            </label>
            <button type="button" className="iconButton danger" onClick={() => change(rows.filter((item) => item.id !== row.id))} aria-label={t(`Hapus ${row.name || `peserta ${index + 1}`}`, `Remove ${row.name || `person ${index + 1}`}`)}>
              <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

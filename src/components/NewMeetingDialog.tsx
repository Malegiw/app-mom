import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/arc/button/button";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { Input } from "@/components/arc/input/input";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Select } from "@/components/arc/select/select";
import { createMeeting } from "@/lib/db";
import { nowHHMM, todayISO } from "@/lib/format";
import { PLATFORM_IDS, platformLabel, t } from "@/lib/i18n";
import { getSettings } from "@/lib/settings";
import type { Lang, Platform } from "@/lib/types";

export const platformOptions = () => PLATFORM_IDS.map((value) => ({ value, label: platformLabel(value) }));
/** Each language is written in itself, so it can be found by someone who does not read the other. */
export const LANGUAGE_OPTIONS = [
  { value: "id", label: "Indonesia" },
  { value: "en", label: "English" },
];

export function NewMeetingDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("Rapat baru", "New meeting")} description={t("Isi seperlunya. Semua bisa diubah nanti.", "Fill in what you need. Everything can be changed later.")}>
        {/* Mounted only while open, so every new meeting starts from today's date and the current time. */}
        <NewMeetingForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function NewMeetingForm({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState<Platform>("offline");
  const [date, setDate] = useState(todayISO);
  const [startTime, setStartTime] = useState(nowHHMM);
  const [language, setLanguage] = useState<Lang>(() => getSettings().language);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const meeting = await createMeeting({ title, platform, date, startTime, language, notetaker: getSettings().notetaker });
      onDone();
      navigate(`/rapat/${meeting.id}?tab=transkrip`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Input
        label={t("Judul rapat", "Meeting title")}
        placeholder={t("Contoh: Rapat koordinasi mingguan", "Example: Weekly coordination")}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        autoFocus
      />
      <Select label={t("Pelaksanaan", "Held")} options={platformOptions()} value={platform} onValueChange={(value) => setPlatform(value as Platform)} />
      <div className="fieldGrid">
        <Input label={t("Tanggal", "Date")} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        <Input label={t("Waktu mulai", "Start time")} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} />
      </div>
      <div className="labeled">
        <span>{t("Bahasa yang dipakai di rapat", "Language spoken in the meeting")}</span>
        <SegmentedControl label={t("Bahasa yang dipakai di rapat", "Language spoken in the meeting")} options={LANGUAGE_OPTIONS} value={language} onValueChange={(value) => setLanguage(value as Lang)} fullWidth />
      </div>
      <div className="formActions">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("Batal", "Cancel")}
        </Button>
        <Button type="submit" className="tone-accent" loading={saving}>
          {t("Buat rapat", "Create meeting")}
        </Button>
      </div>
    </form>
  );
}

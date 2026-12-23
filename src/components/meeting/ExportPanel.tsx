import { useState } from "react";
import { documentLanguage, exportDescription, exportMeeting, EXPORT_INFO, type ExportKind } from "@/lib/export";
import { minutesToText } from "@/lib/export/text";
import { t } from "@/lib/i18n";
import { getSettings } from "@/lib/settings";
import type { Meeting } from "@/lib/types";

type ExportState = { status: "idle" } | { status: "working" } | { status: "done"; fileName: string } | { status: "error"; message: string };

const KINDS: { kind: ExportKind; mark: string }[] = [
  { kind: "docx", mark: "DOC" },
  { kind: "xlsx", mark: "XLS" },
  { kind: "pptx", mark: "PPT" },
];

/** Runs one export and reports where it stands, shared by the cards below and the header menu. */
export function useExporter(meeting: Meeting) {
  const [states, setStates] = useState<Record<ExportKind, ExportState>>({ docx: { status: "idle" }, xlsx: { status: "idle" }, pptx: { status: "idle" } });

  async function run(kind: ExportKind) {
    setStates((current) => ({ ...current, [kind]: { status: "working" } }));
    try {
      const fileName = await exportMeeting(kind, meeting, getSettings().organization);
      setStates((current) => ({ ...current, [kind]: { status: "done", fileName } }));
      return fileName;
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : t("Berkas gagal dibuat.", "The file could not be made.");
      setStates((current) => ({ ...current, [kind]: { status: "error", message } }));
      return null;
    }
  }

  return { states, run };
}

export function ExportPanel({ meeting }: { meeting: Meeting }) {
  const { states, run } = useExporter(meeting);
  const [copied, setCopied] = useState<"no" | "yes" | "refused">("no");

  async function copy() {
    try {
      await navigator.clipboard.writeText(minutesToText(meeting, documentLanguage(meeting)));
      setCopied("yes");
    } catch {
      setCopied("refused");
    }
    window.setTimeout(() => setCopied("no"), 3000);
  }

  return (
    <div className="exports">
      {KINDS.map(({ kind, mark }) => {
        const state = states[kind];
        const { label } = EXPORT_INFO[kind];
        return (
          <button key={kind} type="button" className="exportCard" onClick={() => void run(kind)} disabled={state.status === "working"} aria-busy={state.status === "working"}>
            <span className="fileMark" aria-hidden="true">
              {mark}
            </span>
            <strong>{state.status === "working" ? t(`Menyiapkan ${label}`, `Preparing ${label}`) : t(`Unduh ${label}`, `Download ${label}`)}</strong>
            <small role="status">
              {state.status === "done" ? t(`Tersimpan: ${state.fileName}`, `Saved: ${state.fileName}`) : state.status === "error" ? t(`Gagal: ${state.message}`, `Failed: ${state.message}`) : exportDescription(kind)}
            </small>
          </button>
        );
      })}
      {meeting.minutes ? (
        <button type="button" className="exportCard" onClick={() => void copy()}>
          <span className="fileMark" aria-hidden="true">
            TXT
          </span>
          <strong>{copied === "yes" ? t("Tersalin", "Copied") : t("Salin sebagai teks", "Copy as text")}</strong>
          <small role="status">{copied === "refused" ? t("Browser menolak menyalin", "The browser refused to copy") : t("Untuk ditempel di WhatsApp, Teams, atau email", "To paste into WhatsApp, Teams, or an email")}</small>
        </button>
      ) : null}
    </div>
  );
}

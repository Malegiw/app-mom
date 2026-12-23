import { useMemo, useState } from "react";
import { Check, ChevronRight, ClipboardPaste, ExternalLink } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Textarea } from "@/components/arc/textarea/textarea";
import { buildHandoffPrompt, HandoffError, parseHandoffReply } from "@/lib/handoff";
import { t } from "@/lib/i18n";
import { saveVisuals, storeMinutes } from "@/lib/minutesJobs";
import { getSettings, useSettings } from "@/lib/settings";
import type { Meeting } from "@/lib/types";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/**
 * Minutes through the person's own Claude subscription: copy one prompt into claude.ai, then paste
 * the reply back. No API key, no extra credit, and nothing leaves this app by itself.
 */
export function HandoffPanel({ meeting, onDone, onCancel }: { meeting: Meeting; onDone: () => void; onCancel: () => void }) {
  const { language, detail } = useSettings();
  const [copied, setCopied] = useState(false);
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const prompt = useMemo(() => {
    try {
      return buildHandoffPrompt(meeting, language, detail);
    } catch (cause) {
      return cause instanceof HandoffError ? cause.message : "";
    }
  }, [meeting, language, detail]);
  const ready = meeting.segments.length > 0;

  /** One tap: copies the prompt and opens Claude in a new tab. */
  async function copyAndOpen() {
    setError(null);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(t("Browser menolak menyalin. Buka Cara manual di bawah, pilih seluruh teksnya, lalu salin sendiri.", "The browser refused to copy. Open By hand below, select all of the text, and copy it yourself."));
      return;
    }
    window.open("https://claude.ai/new", "_blank", "noopener");
  }

  /** One tap: reads Claude's answer from the clipboard and builds the minutes from it. */
  async function pasteAndApply() {
    setError(null);
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setError(t("Browser tidak mengizinkan membaca salinan. Buka Cara manual di bawah dan tempel jawaban Claude di sana.", "The browser does not allow reading what you copied. Open By hand below and paste Claude's answer there."));
      return;
    }
    setReply(text);
    await apply(text);
  }

  async function apply(raw = reply) {
    setError(null);
    setSaving(true);
    try {
      const result = parseHandoffReply(raw);
      await storeMinutes(meeting, result, "claude.ai", { language: getSettings().language, detail: getSettings().detail });
      await saveVisuals(meeting.id, result.visuals);
      onDone();
    } catch (cause) {
      setError(cause instanceof HandoffError ? cause.message : t("Notulen gagal disimpan. Coba lagi.", "The minutes could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel stack" data-editing="">
      <div>
        <h2 className="sectionTitle">{t("Buat notulen lewat claude.ai", "Write the minutes through claude.ai")}</h2>
        <p className="muted">{t("Memakai langganan Claude Anda, tanpa kunci API.", "Uses your Claude subscription, without an API key.")}</p>
      </div>

      {error ? (
        <Alert tone="danger" title={t("Belum berhasil", "That did not work")} onDismiss={() => setError(null)}>
          {error}
        </Alert>
      ) : null}

      <ol className="steps">
        <li>{t("Ketuk Salin dan buka Claude, tempel di percakapan baru, lalu kirim.", "Tap Copy and open Claude, paste into a new chat, and send it.")}</li>
        <li>{t("Setelah Claude menjawab, ketuk tombol salin pada jawabannya.", "When Claude has answered, tap the copy button on its answer.")}</li>
        <li>{t("Kembali ke sini dan ketuk Tempel jawaban. Notulen dan gambarnya langsung dibuat.", "Come back here and tap Paste the answer. The minutes and pictures are made right away.")}</li>
      </ol>

      <div className="row">
        <Button className="tone-accent" onClick={() => void copyAndOpen()} disabled={!ready}>
          {copied ? <Check {...ICON} /> : <ExternalLink {...ICON} />}
          {copied ? t("Tersalin", "Copied") : t("Salin dan buka Claude", "Copy and open Claude")}
        </Button>
        <Button variant="secondary" onClick={() => void pasteAndApply()} disabled={!ready} loading={saving}>
          <ClipboardPaste {...ICON} />
          {t("Tempel jawaban", "Paste the answer")}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t("Batal", "Cancel")}
        </Button>
      </div>

      <details className="fold">
        <summary>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          {t("Cara manual", "By hand")}
        </summary>
        <div className="stack">
          <Textarea label={t("Teks untuk Claude", "Text for Claude")} value={prompt} readOnly rows={5} spellCheck={false} onFocus={(event) => event.currentTarget.select()} />
          <Textarea
            label={t("Jawaban Claude", "Claude's answer")}
            description={t("Tempel seluruh jawaban, termasuk teks di sekitarnya", "Paste the whole answer, including any text around it")}
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            rows={8}
            spellCheck={false}
          />
          <div>
            <Button className="tone-accent" onClick={() => void apply()} disabled={!reply.trim() || saving}>
              {t("Buat notulen dari jawaban", "Make the minutes from the answer")}
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}

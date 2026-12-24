import { useState } from "react";
import { ChevronRight, ClipboardPaste, ExternalLink } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Input } from "@/components/arc/input/input";
import { Textarea } from "@/components/arc/textarea/textarea";
import { useToast } from "@/components/Toaster";
import { formatClock } from "@/lib/format";
import { t } from "@/lib/i18n";
import { addVideoTranscript, rememberVideo } from "@/lib/importJobs";
import { isNative } from "@/lib/native";
import { parseVideoPaste } from "@/lib/transcript";
import type { Meeting } from "@/lib/types";
import { openForTranscript, youtubeId, youtubeLabel } from "@/lib/youtube";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The shortest link to a video. Anything shorter may still be on its way in. */
const WHOLE_LINK = "https://youtu.be/".length + 11;

const byTouch = () => isNative() || window.matchMedia("(pointer: coarse)").matches;

/**
 * Words from a YouTube video. YouTube does not let other apps fetch a video or its captions, so the
 * person copies the transcript from the page, and Notula takes care of everything around that.
 */
export function YouTubePanel({ meeting }: { meeting: Meeting }) {
  const notify = useToast();
  const last = meeting.videos?.at(-1);
  const [link, setLink] = useState(last ? `https://${youtubeLabel(last.id)}` : "");
  const [leftField, setLeftField] = useState(false);
  const [text, setText] = useState("");
  const [byHand, setByHand] = useState(false);
  const [error, setError] = useState<{ title: string; text: string } | null>(null);

  const id = youtubeId(link);
  const opened = id !== null && (meeting.videos?.some((video) => video.id === id) ?? false);
  const wrong = !id && link.trim() !== "" && (leftField || link.trim().length > WHOLE_LINK);
  const touch = byTouch();
  const where = isNative() ? "Safari" : "browser";

  function open() {
    if (!id) return;
    setError(null);
    void rememberVideo(meeting.id, id);
    openForTranscript(id);
  }

  async function add(input: string, sure: boolean) {
    if (!id) return;
    setError(null);
    const transcript = parseVideoPaste(input);
    const timed = transcript.segments.some((segment) => segment.start !== null);
    if (!timed && !sure) {
      const onlyLink = input.trim().length < 300 && youtubeId(input) !== null;
      setText(onlyLink ? "" : input);
      setByHand(!onlyLink && input.trim() !== "");
      setError(
        onlyLink || !input.trim()
          ? { title: t("Transkripnya belum tersalin", "The transcript was not copied yet"), text: onlyLink ? t("Yang tersalin masih tautan videonya. Salin teks transkripnya dulu, lalu ketuk Tempel transkrip lagi.", "What you copied is still the link to the video. Copy the text of its transcript first, then tap Paste transcript again.") : t("Salin teks transkripnya dulu, lalu ketuk Tempel transkrip lagi.", "Copy the text of the transcript first, then tap Paste transcript again.") }
          : { title: t("Tidak ada waktu di teks ini", "This text holds no times"), text: t("Transkrip YouTube selalu membawa waktu. Periksa teksnya di bawah. Bila memang itu yang Anda mau, ketuk Tambahkan ke transkrip.", "A YouTube transcript always carries times. Check the text below. If it is what you want, tap Add to the transcript.") },
      );
      return;
    }
    if (transcript.segments.length === 0) return;
    await addVideoTranscript(meeting.id, id, transcript);
    setText("");
    setByHand(false);
    notify(t("Transkrip YouTube masuk", "YouTube transcript added"), timed ? t(`Sampai ${formatClock(transcript.until)} di videonya`, `Up to ${formatClock(transcript.until)} in the video`) : undefined);
  }

  async function paste() {
    let copied: string;
    try {
      copied = await navigator.clipboard.readText();
    } catch {
      setByHand(true);
      setError({ title: t("Salinan tidak bisa dibaca", "What you copied could not be read"), text: t("Tempel teksnya sendiri di kolom di bawah.", "Paste the text yourself in the field below.") });
      return;
    }
    await add(copied, false);
  }

  return (
    <div className="stack">
      <Input
        label={t("Tautan video YouTube", "YouTube video link")}
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://youtu.be/..."
        value={link}
        error={wrong ? t("Ini bukan tautan video YouTube. Di YouTube, ketuk Bagikan lalu Salin link.", "This is not a link to a YouTube video. In YouTube, tap Share and then Copy link.") : undefined}
        onChange={(event) => {
          setLink(event.target.value);
          setError(null);
        }}
        onFocus={() => setLeftField(false)}
        onBlur={() => setLeftField(true)}
      />

      <ol className="steps">
        <li>
          {touch
            ? t(`Ketuk Buka video. Di ${where}, buka deskripsi videonya lalu ketuk Tampilkan transkrip.`, `Tap Open video. In ${isNative() ? where : "the browser"}, open the video's description and tap Show transcript.`)
            : t("Klik Buka video. Buka deskripsi videonya lalu klik Tampilkan transkrip.", "Click Open video. Open the video's description and click Show transcript.")}
        </li>
        <li>
          {touch
            ? t("Tahan jari pada judul video di bawah transkrip. Tarik pegangan kiri ke atas sampai awal transkrip, lalu ketuk Salin.", "Hold a finger on the video title below the transcript. Drag the left handle up to the start of the transcript, then tap Copy.")
            : t("Pilih teks transkripnya dari awal sampai akhir, lalu salin.", "Select the text of the transcript from start to end, then copy it.")}
        </li>
        <li>{touch ? t("Kembali ke sini, ketuk Tempel transkrip, lalu ketuk Tempel bila tombol kecilnya muncul.", "Come back here, tap Paste transcript, then tap Paste if the small button appears.") : t("Kembali ke sini dan klik Tempel transkrip.", "Come back here and click Paste transcript.")}</li>
      </ol>

      {error ? (
        <Alert tone="warning" title={error.title} onDismiss={() => setError(null)}>
          {error.text}
        </Alert>
      ) : null}

      <div className="row">
        <Button className={opened ? undefined : "tone-accent"} variant={opened ? "secondary" : "primary"} onClick={open} disabled={!id}>
          <ExternalLink {...ICON} />
          {t("Buka video", "Open video")}
        </Button>
        <Button className={opened ? "tone-accent" : undefined} variant={opened ? "primary" : "secondary"} onClick={() => void paste()} disabled={!id}>
          <ClipboardPaste {...ICON} />
          {t("Tempel transkrip", "Paste transcript")}
        </Button>
      </div>

      <details className="fold" open={byHand} onToggle={(event) => setByHand(event.currentTarget.open)}>
        <summary>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          {t("Tempel sendiri", "Paste by hand")}
        </summary>
        <div className="stack">
          <Textarea label={t("Teks transkrip YouTube", "YouTube transcript text")} value={text} onChange={(event) => setText(event.target.value)} rows={6} spellCheck={false} />
          <div className="formActions">
            <Button className="tone-accent" onClick={() => void add(text, true)} disabled={!id || !text.trim()}>
              {t("Tambahkan ke transkrip", "Add to the transcript")}
            </Button>
          </div>
        </div>
      </details>

      <p className="muted small">{t("Notula hanya menyimpan tautan dan teksnya, bukan videonya. Video tanpa transkrip belum bisa dipakai.", "Notula only keeps the link and the text, not the video. Videos without a transcript cannot be used yet.")}</p>
    </div>
  );
}

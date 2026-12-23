import { Pause, Play, RotateCcw, RotateCw, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { formatClock } from "@/lib/format";
import { formatNumber, t } from "@/lib/i18n";
import { usePlayer, usePlayerValue } from "@/lib/player";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;

/** Appears once something is played: pause, step back ten seconds to hear a name again, change the speed. */
export function PlayerBar() {
  const player = usePlayer();
  const loaded = usePlayerValue((state) => state.trackId !== null);
  const playing = usePlayerValue((state) => state.playing);
  const failed = usePlayerValue((state) => state.failed);
  const at = usePlayerValue((state) => Math.floor(state.at));
  const start = usePlayerValue((state) => state.start);
  const end = usePlayerValue((state) => Math.floor(state.end));
  const rate = usePlayerValue((state) => state.rate);
  if (!loaded) return null;

  return (
    <div className="dock" role="region" aria-label={t("Pemutar rekaman", "Recording player")}>
      <button type="button" className="playButton" onClick={player.toggle} disabled={failed} aria-label={playing ? t("Jeda", "Pause") : t("Putar", "Play")}>
        {playing ? <Pause {...ICON} /> : <Play {...ICON} />}
      </button>
      {failed ? (
        <span className="grow small">{t("Rekaman ini tidak bisa diputar di browser ini. Unduh berkasnya untuk mendengarkan.", "This browser cannot play the recording. Download the file to listen.")}</span>
      ) : (
        <>
          <button type="button" className="iconButton" onClick={() => player.skip(-10)} aria-label={t("Mundur 10 detik", "Back 10 seconds")}>
            <RotateCcw {...ICON} />
          </button>
          <button type="button" className="iconButton wideOnly" onClick={() => player.skip(10)} aria-label={t("Maju 10 detik", "Forward 10 seconds")}>
            <RotateCw {...ICON} />
          </button>
          <span className="nums small">{formatClock(at)}</span>
          <input
            type="range"
            className="playerSeek"
            min={start}
            max={Math.max(end, at, start + 1)}
            value={at}
            onChange={(event) => player.seek(Number(event.target.value))}
            aria-label={t("Posisi rekaman", "Position in the recording")}
            aria-valuetext={formatClock(at)}
          />
          <Button size="sm" variant="ghost" onClick={player.nextRate} aria-label={t(`Kecepatan ${formatNumber(rate)} kali`, `Speed ${formatNumber(rate)} times`)}>
            <span className="nums">{formatNumber(rate)}×</span>
          </Button>
        </>
      )}
      <button type="button" className="iconButton" onClick={player.close} aria-label={t("Tutup pemutar", "Close player")}>
        <X {...ICON} />
      </button>
    </div>
  );
}

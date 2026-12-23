import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { isNative } from "@/lib/native";
import { runningMeeting, saveLeftovers } from "@/lib/recovery";
import { useToast } from "./Toaster";

let checked = false;

/** On launch inside the iPhone and iPad app: return to a running recording and save any that were left behind. */
export function NativeRecovery() {
  const navigate = useNavigate();
  const notify = useToast();
  useEffect(() => {
    if (!isNative() || checked) return;
    checked = true;
    void (async () => {
      const running = await runningMeeting().catch(() => null);
      if (running) navigate(`/rapat/${running}?tab=transkrip`, { replace: true });
      const saved = await saveLeftovers().catch(() => []);
      if (saved.length > 0) notify("Rekaman sebelumnya diselamatkan", `Tersimpan di rapat "${saved[0].title}"${saved.length > 1 ? ` dan ${saved.length - 1} rapat lain` : ""}.`);
    })();
  }, [navigate, notify]);
  return null;
}

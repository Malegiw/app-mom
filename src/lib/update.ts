import { onRelease, pageIsFree } from "./activity";

/**
 * Keeps the installed app current. A new version downloads in the background and takes over the
 * next time it can do so unseen: right after launch, or while Notula is in the background. It never
 * reloads the page during a recording, an import, or while something is being edited.
 */
const JUST_OPENED_MS = 8_000;
const CHECK_EVERY_MS = 60 * 60 * 1000;

export function startUpdates(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const worker = navigator.serviceWorker;
  // The very first install also "takes over", but the page is already the version it installed.
  const hadVersion = worker.controller !== null;
  let waiting = false;

  const reloadWhenUnseen = () => {
    if (!waiting || !pageIsFree()) return;
    if (document.visibilityState === "hidden" || performance.now() < JUST_OPENED_MS) window.location.reload();
  };

  worker.addEventListener("controllerchange", () => {
    if (!hadVersion) return;
    waiting = true;
    reloadWhenUnseen();
  });

  void worker
    .register("./sw.js", { scope: "./" })
    .then((registration) => {
      const check = () => void registration.update().catch(() => undefined);
      window.setInterval(check, CHECK_EVERY_MS);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") check();
        else reloadWhenUnseen();
      });
    })
    .catch(() => undefined);
  onRelease(reloadWhenUnseen);
}

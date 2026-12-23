import { useEffect, useRef } from "react";
import type { Mark } from "@/lib/types";
import type { Recorder } from "./useRecorder";

const BAR = 3;
const STEP = 5;
const EVERY_MS = 100;

/**
 * The voice coming in right now: the newest sound enters on the right and moves left, the way the
 * meeting line will show it later. Moments that were just marked stand taller.
 */
export function LiveLine({ recorder, marks = [], height = 64 }: { recorder: Recorder; marks?: Mark[]; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const level = useRef(recorder.level);
  level.current = recorder.level;
  const marked = useRef<number[]>([]);
  marked.current = marks.map((mark) => mark.at);
  const clock = useRef(0);
  clock.current = recorder.base + recorder.elapsed;
  const running = useRef(false);
  running.current = recorder.status === "recording";

  useEffect(() => {
    const node = canvas.current;
    // The mini window is a window of its own. Its own frame clock keeps going when the page is hidden.
    const view = node?.ownerDocument.defaultView;
    const context = node?.getContext("2d");
    if (!node || !view || !context) return;

    let bars: { level: number; mark: boolean }[] = [];
    let seen = marked.current.length;
    let frame = 0;
    let last = 0;
    let width = 0;
    const measure = () => {
      const ratio = view.devicePixelRatio || 1;
      width = node.clientWidth;
      node.width = Math.max(1, Math.round(width * ratio));
      node.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    measure();
    const observer = new view.ResizeObserver(measure);
    observer.observe(node);

    const draw = (now: number) => {
      frame = view.requestAnimationFrame(draw);
      if (now - last < EVERY_MS) return;
      last = now;
      if (running.current) {
        bars.push({ level: level.current(), mark: marked.current.length > seen });
        seen = marked.current.length;
        bars = bars.slice(-Math.ceil(width / STEP) - 1);
      }
      const style = view.getComputedStyle(node);
      const voice = style.getPropertyValue("--voice").trim() || "#fe5000";
      const rest = style.getPropertyValue("--border-strong").trim() || "#c3ccd6";
      const ink = style.getPropertyValue("--foreground").trim() || "#0b2239";
      context.clearRect(0, 0, width, height);
      context.fillStyle = rest;
      context.fillRect(0, height / 2 - 0.5, Math.max(0, width - bars.length * STEP), 1);
      bars.forEach((bar, index) => {
        const x = width - (bars.length - index) * STEP;
        const tall = bar.mark ? height : Math.max(3, Math.pow(bar.level, 0.7) * (height - 8));
        context.fillStyle = bar.mark ? ink : running.current ? voice : rest;
        context.beginPath();
        context.roundRect(x, (height - tall) / 2, BAR, tall, 1.5);
        context.fill();
      });
    };
    frame = view.requestAnimationFrame(draw);
    return () => {
      view.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [height]);

  return <canvas ref={canvas} className="liveLine" style={{ height }} aria-hidden="true" />;
}

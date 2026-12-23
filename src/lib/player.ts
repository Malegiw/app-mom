import { createContext, useContext, useSyncExternalStore } from "react";
import type { Asset } from "./types";

/**
 * Plays the meeting's recordings on the meeting's own clock, so any time in the minutes or the
 * transcript can be heard. A meeting may hold several recordings, each starting at its own offset.
 */

export interface PlayerState {
  /** The recording that is loaded, or null while nothing has been played. */
  trackId: string | null;
  name: string;
  playing: boolean;
  /** Position on the meeting's clock, in seconds. */
  at: number;
  start: number;
  /** End of this recording, or 0 while its length is still unknown. */
  end: number;
  rate: number;
  failed: boolean;
}

const RESTING: PlayerState = { trackId: null, name: "", playing: false, at: 0, start: 0, end: 0, rate: 1, failed: false };
export const RATES = [1, 1.25, 1.5, 2];

export class MeetingPlayer {
  private state = RESTING;
  private listeners = new Set<() => void>();
  private tracks: Asset[] = [];
  private audio: HTMLAudioElement | null = null;
  private url = "";
  private wanted: number | null = null;
  private measuring = false;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  get = () => this.state;

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  setTracks(assets: Asset[]) {
    this.tracks = [...assets].sort((a, b) => (a.offsetSec ?? 0) - (b.offsetSec ?? 0));
    if (this.state.trackId && !this.tracks.some((track) => track.id === this.state.trackId)) this.close();
  }

  /** The recording that covers a moment, or null when there is none. */
  trackFor(at: number): Asset | null {
    let found: Asset | null = null;
    for (const track of this.tracks) if ((track.offsetSec ?? 0) <= at + 0.5) found = track;
    return found;
  }

  private element(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const audio = new Audio();
    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", () => {
      // A recording saved straight from the browser does not know its own length. Seeking far past
      // the end makes the browser work it out.
      if (audio.duration === Infinity) {
        this.measuring = true;
        audio.currentTime = 1e7;
        return;
      }
      this.settle();
    });
    audio.addEventListener("durationchange", () => {
      if (this.measuring && Number.isFinite(audio.duration)) this.settle();
    });
    audio.addEventListener("seeked", () => {
      if (this.measuring && Number.isFinite(audio.duration)) this.settle();
    });
    audio.addEventListener("timeupdate", () => {
      if (!this.measuring && this.wanted === null) this.set({ at: this.state.start + audio.currentTime });
    });
    audio.addEventListener("playing", () => this.set({ playing: true, failed: false }));
    audio.addEventListener("pause", () => this.set({ playing: false }));
    audio.addEventListener("ended", () => this.set({ playing: false }));
    audio.addEventListener("error", () => {
      if (audio.getAttribute("src")) this.set({ playing: false, failed: true });
    });
    this.audio = audio;
    return audio;
  }

  /** The length is known: go to the moment that was asked for. */
  private settle() {
    const audio = this.element();
    this.measuring = false;
    const length = Number.isFinite(audio.duration) ? audio.duration : 0;
    const target = this.wanted ?? 0;
    this.wanted = null;
    audio.playbackRate = this.state.rate;
    audio.currentTime = length > 0 ? Math.min(target, Math.max(0, length - 0.2)) : target;
    this.set({ end: this.state.start + length, at: this.state.start + audio.currentTime });
  }

  /** Starts playing at a moment of the meeting. Must be called from a tap, or the browser may refuse. */
  playAt = (at: number, trackId?: string): boolean => {
    const track = trackId ? this.tracks.find((item) => item.id === trackId) : this.trackFor(at);
    if (!track) return false;
    const audio = this.element();
    const start = track.offsetSec ?? 0;
    const inside = Math.max(0, at - start);
    if (this.state.trackId !== track.id || this.state.failed) {
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(track.blob);
      this.wanted = inside;
      this.measuring = false;
      this.set({ trackId: track.id, name: track.name, start, end: 0, at, failed: false });
      audio.src = this.url;
    } else if (this.wanted !== null || this.measuring) {
      this.wanted = inside;
    } else {
      audio.currentTime = inside;
      this.set({ at: start + inside });
    }
    void audio.play().catch(() => this.set({ playing: false }));
    return true;
  };

  toggle = () => {
    const audio = this.element();
    if (!this.state.trackId) return;
    if (audio.paused) void audio.play().catch(() => this.set({ playing: false }));
    else audio.pause();
  };

  pause = () => this.audio?.pause();

  skip = (seconds: number) => this.seek(this.state.at + seconds);

  /** Moves within what is loaded, playing or not. Crossing into another recording loads that one. */
  seek = (at: number) => {
    if (!this.state.trackId) return;
    const target = Math.max(0, at);
    if (this.trackFor(target)?.id !== this.state.trackId && this.trackFor(target)) {
      this.playAt(target);
      return;
    }
    const inside = Math.max(0, target - this.state.start);
    if (this.wanted !== null || this.measuring) this.wanted = inside;
    else this.element().currentTime = inside;
    this.set({ at: this.state.start + inside });
  };

  nextRate = () => {
    const rate = RATES[(RATES.indexOf(this.state.rate) + 1) % RATES.length];
    this.element().playbackRate = rate;
    this.set({ rate });
  };

  close = () => {
    this.wanted = null;
    this.measuring = false;
    const audio = this.audio;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = "";
    this.set({ ...RESTING, rate: this.state.rate });
  };
}

export const PlayerContext = createContext<MeetingPlayer | null>(null);

export function usePlayer(): MeetingPlayer {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer needs a PlayerContext");
  return player;
}

/** Follows one value of the player. A component re-renders only when that value changes. */
export function usePlayerValue<T extends string | number | boolean | null>(select: (state: PlayerState) => T): T {
  const player = usePlayer();
  return useSyncExternalStore(player.subscribe, () => select(player.get()));
}

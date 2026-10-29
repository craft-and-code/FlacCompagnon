// Native events may beat the IPC acknowledgement. Keep only the newest native
// owner while one Play is pending, with a terminal event taking precedence.
import type { PlaybackFailure, PlaybackFinished, PlaybackStarted } from "../types";
export type PlaybackEvent =
  | {
      kind: "started";
      payload: PlaybackStarted;
    }
  | {
      kind: "finished";
      payload: PlaybackFinished;
    }
  | {
      kind: "error";
      payload: PlaybackFailure;
    };
export class PendingPlaybackEvents {
  private owner: number | null = null;
  private started: PlaybackEvent | null = null;
  private terminal: PlaybackEvent | null = null;
  clear() {
    this.owner = null;
    this.started = null;
    this.terminal = null;
  }
  record(event: PlaybackEvent) {
    const owner = event.payload.request_id;
    if (this.owner != null && owner < this.owner) return;
    if (owner !== this.owner) {
      this.clear();
      this.owner = owner;
    }
    if (event.kind === "started") this.started = event;
    else this.terminal = event;
  }
  take(owner: number): PlaybackEvent[] {
    const values =
      owner === this.owner
        ? [this.started, this.terminal].filter((v): v is PlaybackEvent => v != null)
        : [];
    this.clear();
    return values;
  }
}
// Listener registration and the mount-time Stop must complete before Play.
export class PlaybackReadiness {
  private ready = false;
  private failure: unknown;
  private generation = 0;
  private waiters: Array<{
    resolve: () => void;
    reject: (reason: unknown) => void;
  }> = [];
  connect(work: Promise<unknown>) {
    const generation = ++this.generation;
    this.ready = false;
    this.failure = undefined;
    void work.then(
      () => {
        if (generation !== this.generation) return;
        this.ready = true;
        for (const waiter of this.waiters.splice(0)) waiter.resolve();
      },
      (error) => {
        if (generation === this.generation) this.close(error);
      },
    );
  }
  wait(): Promise<void> {
    if (this.ready) return Promise.resolve();
    if (this.failure !== undefined) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => this.waiters.push({ resolve, reject }));
  }
  close(error: unknown = new Error("Playback listeners were retired.")) {
    this.generation++;
    this.ready = false;
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }
}

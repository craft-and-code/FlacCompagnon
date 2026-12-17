import { createSignal, onCleanup } from "solid-js";
import type { Channel } from "./model";
import type { Span } from "./geometry";

/** Only user gestures can start audio. Retire a pending resume when the track or selection changes. */
export function useListen(
  buffer: AudioBuffer,
  channel: () => Channel,
  onError: () => void,
  initial = 0,
) {
  const [playing, setPlaying] = createSignal(false),
    [cursor, seek] = createSignal(initial);
  const [loop, setLoop] = createSignal(false),
    [mono, setMono] = createSignal(false);
  let context: AudioContext | undefined, source: AudioBufferSourceNode | undefined;
  let current: Span | undefined;
  let frame = 0,
    generation = 0;
  function stop() {
    generation++;
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
      source = undefined;
    }
    cancelAnimationFrame(frame);
    setPlaying(false);
  }
  async function play(span: Span, at = cursor()) {
    stop();
    current = span;
    const offset = at >= span.start && at < span.end ? at : span.start;
    seek(offset);
    const ticket = generation;
    // Keep the intent alive across consecutive inputs before resume() resolves.
    setPlaying(true);
    try {
      const ctx = (context ??= new AudioContext());
      await ctx.resume();
      if (ticket !== generation) return;
      const node = (source = ctx.createBufferSource());
      node.buffer = buffer;
      const gain = ctx.createGain();
      gain.gain.value = 0.65;
      if (buffer.numberOfChannels === 2 && channel() !== "mix") {
        const split = ctx.createChannelSplitter(2);
        node.connect(split);
        split.connect(gain, channel() === "right" ? 1 : 0);
      } else {
        if (mono()) {
          gain.channelCount = 1;
          gain.channelCountMode = "explicit";
        }
        node.connect(gain);
      }
      gain.connect(ctx.destination);
      node.loop = loop();
      node.loopStart = span.start;
      node.loopEnd = span.end;
      const start = ctx.currentTime;
      node.onended = () => {
        stop();
        seek(span.start);
      };
      if (loop()) node.start(0, offset);
      else node.start(0, offset, span.end - offset);
      function tick() {
        const elapsed = offset - span.start + ctx.currentTime - start;
        seek(span.start + (elapsed % (span.end - span.start)));
        frame = requestAnimationFrame(tick);
      }
      tick();
    } catch {
      if (ticket === generation) {
        stop();
        onError();
      }
    }
  }
  onCleanup(() => {
    stop();
    void context?.close();
  });
  return {
    playing,
    loop,
    mono,
    cursor,
    seek: (time: number, span?: Span) => {
      seek(time);
      if (span && playing()) void play(span);
    },
    play,
    stop,
    toggleLoop: () => {
      setLoop(!loop());
      if (playing() && current) void play(current);
    },
    toggleMono: () => {
      setMono(!mono());
      if (playing() && current) void play(current);
    },
  };
}

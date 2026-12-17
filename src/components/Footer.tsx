import { createMemo, Show } from "solid-js";
// A footer bar grafted directly onto the bottom of the results table — see
// Footer.css and ResultsTable.css's `.table-wrap` for the flat-seam styling
// that makes the two read as one piece. Rendered as the table's own next
// sibling inside `.results` (App.tsx), not elsewhere, so it only ever
// spans the table's width, not the tag panel beside it, and shares its
// `hasResults` condition — nothing to summarize or play before then.
import type { FileAnalysis, TagSet } from "../types";
import "./Footer.css";
import { FooterStats } from "./FooterStats";
import { NowPlayingInfo } from "./NowPlayingInfo";
import { PlaybackOutputControls } from "./PlaybackOutputControls";
import { PlaybackSeekBar } from "./PlaybackSeekBar";
import { PlaybackTransport } from "./PlaybackTransport";
import { VerdictLegend } from "./VerdictLegend";
import type { NowPlaying } from "./usePlayback";
import type { usePlaybackOutput } from "./usePlaybackOutput";
export interface FooterProps {
  files: FileAnalysis[];
  selectedPaths: string[];
  tags: Pick<ReadonlyMap<string, TagSet | null>, "get">;
  nowPlaying: NowPlaying | null;
  paused: boolean;
  position: number;
  volume: number;
  muted: boolean;
  canGoPrevious: boolean;
  canGoNext: boolean;
  canStart: boolean;
  output: ReturnType<typeof usePlaybackOutput>;
  onPrevious: () => void;
  onTogglePause: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
}
export function Footer(props: FooterProps) {
  const playingFile = createMemo(() =>
    props.nowPlaying ? props.files.find((f) => f.path === props.nowPlaying?.path) : undefined,
  );
  const opening = createMemo(() => props.nowPlaying != null && !props.nowPlaying.transport);
  const transport = createMemo(() => props.nowPlaying?.transport ?? null);
  const duration = createMemo(() => {
    const current = transport();
    if (opening()) return null;
    return current?.mode === "dop" ? current.duration_secs : (playingFile()?.duration_secs ?? null);
  });
  return (
    <div class="footer">
      <VerdictLegend files={props.files} />
      <div class="footer-main">
        <Show
          when={playingFile()}
          fallback={<FooterStats files={props.files} selectedPaths={props.selectedPaths} />}
        >
          {(file) => <NowPlayingInfo file={file()} tag={props.tags.get(file().path)} />}
        </Show>
        <PlaybackTransport
          canGoPrevious={props.canGoPrevious}
          canGoNext={props.canGoNext}
          playing={props.nowPlaying != null && !props.paused && !opening()}
          opening={opening()}
          disabled={props.nowPlaying == null && !props.canStart}
          requestId={props.nowPlaying?.requestId ?? null}
          onPrevious={props.onPrevious}
          onTogglePause={props.onTogglePause}
          onNext={props.onNext}
        />
        <PlaybackSeekBar
          position={props.position}
          duration={duration()}
          volume={props.volume}
          muted={transport()?.mode === "integer" ? false : props.muted}
          volumeDisabled={transport()?.mode === "dop" || transport()?.mode === "integer"}
          muteDisabled={transport()?.mode === "integer"}
          onSeek={props.onSeek}
          onToggleMute={props.onToggleMute}
          onVolumeChange={props.onVolumeChange}
        />
      </div>
      <PlaybackOutputControls
        settings={props.output.settings}
        devices={props.output.devices}
        loading={props.output.loading}
        onChange={props.output.setSettings}
        onRefresh={props.output.refresh}
        opening={opening()}
        paused={props.paused}
        transport={transport()}
      />
    </div>
  );
}

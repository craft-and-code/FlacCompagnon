import { Music } from "lucide-solid";
import { createMemo, Show } from "solid-js";
import { coverDataUrl, formatSampleRate, splitStem } from "../format";
import type { FileAnalysis, TagSet } from "../types";
import "./NowPlayingInfo.css";

export interface NowPlayingInfoProps {
  file: FileAnalysis;
  /// `undefined` while the tags are still loading, `null` when they could not be read.
  tag: TagSet | null | undefined;
}

/** The footer's left section while a track plays: what is playing, before the transport. */
export function NowPlayingInfo(props: NowPlayingInfoProps) {
  const cover = createMemo(() => {
    const pictures = props.tag?.pictures ?? [];
    const front = pictures.find((p) => p.picture_type === "CoverFront") ?? pictures[0];
    return front ? coverDataUrl(front) : null;
  });
  const title = () => props.tag?.title || splitStem(props.file.file_name).stem;
  const details = () =>
    [
      props.tag?.artist,
      props.file.format,
      props.file.declared_bits ? `${props.file.declared_bits}-bit` : null,
      props.file.sample_rate ? formatSampleRate(props.file.sample_rate) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div class="now-playing" title={props.file.path}>
      <div class="now-playing-cover">
        <Show when={cover()} fallback={<Music size={18} strokeWidth={1.6} aria-hidden="true" />}>
          {(src) => <img src={src()} alt="" />}
        </Show>
      </div>
      <div class="now-playing-text">
        <span class="now-playing-title">{title()}</span>
        <span class="now-playing-details">{details()}</span>
      </div>
    </div>
  );
}

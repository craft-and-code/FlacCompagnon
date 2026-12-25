import { createMemo } from "solid-js";
import type { CoverArt, TagSet } from "../types";
import { LookupModal } from "./LookupModal";
import { commonReleaseId, fieldValues } from "./tagSelection";
import { lookupTextPatch } from "./tagWrites";
import type { TagTextField } from "./tagLayout";
import type { DiscogsCredential } from "./useDiscogsCredential";

interface Props {
  open: boolean;
  paths: string[];
  tags: TagSet[];
  credential: DiscogsCredential;
  onClose: () => void;
  onStage: (
    paths: string[],
    fields: Partial<Record<TagTextField, string>>,
    cover: CoverArt | null,
  ) => void;
  onToast: (message: string, kind?: "info" | "error") => void;
}

export function TagTableLookup(props: Props) {
  const prefill = createMemo(() => {
    const fields = fieldValues(props.tags);
    return { artist: fields.album_artist.value || fields.artist.value, album: fields.album.value };
  });
  return (
    <LookupModal
      open={props.open}
      selectedPaths={props.paths}
      existingReleaseId={commonReleaseId(props.tags, props.paths.length)}
      prefill={prefill()}
      discogsCredential={props.credential}
      applyLabel="Apply to table"
      onApply={(release, track) =>
        props.onStage(props.paths, lookupTextPatch(release, track), release.cover)
      }
      onClose={props.onClose}
      onToast={props.onToast}
    />
  );
}

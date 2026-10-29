import { Button } from "@phemios/ui";
// Lookup pop-in, search step: the query box, Discogs credential settings, and
// the candidate list returned by the providers.
import type { LookupCandidate } from "../types";
import { DiscogsCredentialSettings } from "./DiscogsCredentialSettings";
import "./LookupSearchView.css";
import type { DiscogsCredential } from "./useDiscogsCredential";
import type { LookupStatus } from "./useLookup";
export interface LookupSearchViewProps {
  query: string;
  onQueryChange: (query: string) => void;
  onSubmit: () => void;
  searching: boolean;
  discogsCredential: DiscogsCredential;
  status: LookupStatus;
  candidates: LookupCandidate[];
  onPick: (candidate: LookupCandidate) => void;
}
function candidateMeta(c: LookupCandidate): string {
  return [c.year, c.track_count ? `${c.track_count} tracks` : null].filter(Boolean).join(" · ");
}
export function LookupSearchView(props: LookupSearchViewProps) {
  return (
    <div class="lookup-view">
      <form
        class="lookup-search-row"
        onSubmit={(ev) => {
          ev.preventDefault();
          props.onSubmit();
        }}
      >
        <input
          type="text"
          placeholder="Artist – album"
          autocomplete="off"
          autofocus
          value={props.query}
          onInput={(ev) => props.onQueryChange(ev.target.value)}
        />
        <Button class="btn" type="submit" disabled={props.searching} tone="primary">
          Search
        </Button>
      </form>

      <DiscogsCredentialSettings credential={props.discogsCredential} />

      {props.status.msg && (
        <p
          class={
            props.status.kind === "error"
              ? "muted lookup-status lookup-status-error"
              : "muted lookup-status"
          }
        >
          {props.status.msg}
        </p>
      )}

      <div class="lookup-results">
        {props.candidates.map((c) => (
          <button type="button" class="lookup-candidate" onClick={() => props.onPick(c)}>
            <span class="lookup-candidate-source">{c.source}</span>
            <span class="lookup-candidate-main">
              <span class="lookup-candidate-title">{c.title}</span>
              <span class="lookup-candidate-artist">{c.artist || "Unknown artist"}</span>
            </span>
            <span class="lookup-candidate-meta">{candidateMeta(c)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

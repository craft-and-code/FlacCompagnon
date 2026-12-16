import { Accessor, createSignal } from "solid-js";
// The online lookup "session": provider calls, candidate list, release detail,
// and the status/loading the pop-in shows around them.
//
// Every fetch is guarded by a request identity rather than an AbortController
// because the backend calls can't actually be cancelled — the guard just makes
// a superseded response (a newer search, or the pop-in being reopened) render
// nothing instead of overwriting fresher results.
import * as api from "../api";
import type { LookupCandidate, LookupRelease } from "../types";
import { LatestRequest } from "./latestRequest";
import {
  lookupCandidateDetail,
  lookupSearchStatus,
  searchLookupProviders,
} from "./lookupProviders";
import type { DiscogsCredential } from "./useDiscogsCredential";
export interface LookupStatus {
  msg: string;
  kind: "info" | "error";
}
export interface LookupLoading {
  on: boolean;
  label: string;
}
export function useLookup(credential: Accessor<DiscogsCredential>) {
  const [candidates, setCandidates] = createSignal<LookupCandidate[]>([]);
  const [detail, setDetail] = createSignal<LookupRelease | null>(null);
  const [status, setStatusState] = createSignal<LookupStatus>({ msg: "", kind: "info" });
  const [loading, setLoading] = createSignal<LookupLoading>({ on: false, label: "" });
  const [searching, setSearching] = createSignal(false);
  const requests = { current: new LatestRequest() };
  const setStatus = (msg: string, kind: "info" | "error" = "info") => {
    setStatusState({ msg, kind });
  };
  /// Invalidates any in-flight request and clears the session. Called when the
  /// pop-in opens or closes.
  const reset = () => {
    requests.current.cancel();
    setCandidates([]);
    setDetail(null);
    setStatusState({ msg: "", kind: "info" });
    setLoading({ on: false, label: "" });
    setSearching(false);
  };
  const search = async (rawQuery: string) => {
    const query = rawQuery.trim();
    if (!query) return;
    setCandidates([]);
    setSearching(true);
    setStatusState({ msg: "", kind: "info" });
    setLoading({ on: true, label: "Searching…" });
    const result = await requests.current.run((isCurrent) =>
      searchLookupProviders(query, credential().readyForLookup, api, {
        isCurrent,
        publish: (progress) => {
          setCandidates(progress.candidates);
          setStatusState(lookupSearchStatus(progress, false));
          if (progress.musicbrainzFinished) {
            setLoading({ on: false, label: "" });
            setSearching(false);
          }
        },
      }),
    );
    if (result.status !== "success" || !result.isCurrent()) return;
    setLoading({ on: false, label: "" });
    setSearching(false);
    const { candidates: found, errors } = result.value;
    setCandidates(found);
    setStatusState(lookupSearchStatus(result.value, true));
    // Partial failure with results showing is a side note, not the headline.
    return found.length > 0 && errors.length > 0
      ? { message: errors.join(" · "), isCurrent: result.isCurrent }
      : undefined;
  };
  /// Loads a candidate's full track list + cover. Returns whether it actually
  /// loaded, so the "existing MusicBrainz ID" shortcut can fall back to a
  /// normal text search when the tagged ID turns out to be stale (release
  /// merged or deleted on MusicBrainz's side).
  const selectCandidate = async (candidate: LookupCandidate): Promise<boolean> => {
    setSearching(false);
    setStatusState({ msg: "", kind: "info" });
    setLoading({ on: true, label: "Loading track list…" });
    const result = await requests.current.run((isCurrent) =>
      lookupCandidateDetail(candidate, credential().readyForLookup, api, isCurrent),
    );
    if (result.status === "superseded" || !result.isCurrent()) return false;
    setLoading({ on: false, label: "" });
    if (result.status === "success") {
      setDetail(result.value);
      return true;
    }
    setStatusState({ msg: String(result.error), kind: "error" });
    return false;
  };
  /// Back to the candidate list, keeping the results already fetched.
  const clearDetail = () => setDetail(null);
  return {
    get candidates() {
      return candidates();
    },
    get detail() {
      return detail();
    },
    get status() {
      return status();
    },
    get loading() {
      return loading();
    },
    get searching() {
      return searching();
    },
    setStatus,
    reset,
    search,
    selectCandidate,
    clearDetail,
  };
}

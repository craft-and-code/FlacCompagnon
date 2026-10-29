import { Button } from "@phemios/ui";
import { createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
// Extended tags pop-in: every tag lofty read that isn't one of the tag
// panel's own fields (ISRC, BPM, ReplayGain, custom frames, ...). Laid out
// like Mp3tag's own extended-tags editor: click a row to select it, a
// grouped +/− acts on the selection, and Cancel/OK sit on that same bottom
// bar next to the format label.
//
// Editing here never touches disk directly: this pop-in keeps its own local
// draft (seeded from whatever the panel already has staged) and only its own
// OK button merges that draft up into the panel's edit buffer — the same one
// `TagFields`' boxes write into — via `onSave`. It's labeled "OK", not
// "Save", specifically so it doesn't read as writing to disk: the panel's own
// Save is still the only thing that ever does that. Cancel (or the backdrop,
// or Escape — all wired to `onClose`) discards the local draft since it's
// component state that gets reseeded fresh on every open.
import { Minus, Plus } from "lucide-solid";
import * as api from "../api";
import { copyText } from "../clipboard";
import type { AddableTag, FieldEdit } from "../types";
import { AddTagPicker } from "./AddTagPicker";
import { ExtendedTagRow } from "./ExtendedTagRow";
import "./ExtendedTagsModal.css";
import { IconButton } from "./IconButton";
import { Modal } from "./Modal";
import { applyExtraEdits, type ExtendedRow } from "./tagSelection";
import { useExtendedTagsKeyboard } from "./useExtendedTagsKeyboard";
export type { ExtendedRow };
export interface ExtendedTagsModalProps {
  open: boolean;
  /// The selection's extended tags before any edit — from `tagSelection`'s
  /// `extendedRows`, same as before this pop-in could edit anything.
  rows: ExtendedRow[];
  /// Whatever the panel already has staged for extra tags, so reopening this
  /// pop-in after a Save-and-close still shows it.
  pendingEdits: Record<string, FieldEdit>;
  selectedPaths: string[];
  /// Every file format in the selection — shown next to the +/− group, same
  /// as Mp3tag shows the container type next to its own extended tags.
  formats: string[];
  onClose: () => void;
  /// Merges this pop-in's local draft into the panel's edit buffer. Nothing
  /// reaches disk here — the panel's own Save does that, same as any other
  /// staged edit.
  onSave: (patch: Record<string, FieldEdit>) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}
export function ExtendedTagsModal(props: ExtendedTagsModalProps) {
  const [draft, setDraft] = createSignal<Record<string, FieldEdit>>({});
  const [selectedKey, setSelectedKey] = createSignal<string | null>(null);
  const [editingKey, setEditingKey] = createSignal<string | null>(null);
  // A tag just chosen from the "+" picker, not yet given a value — rendered
  // as one extra row, already selected and in edit mode, but not staged into
  // `draft` until it's actually submitted with text (see `submitEdit`).
  const [newRow, setNewRow] = createSignal<{
    key: string;
  } | null>(null);
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [addable, setAddable] = createSignal<AddableTag[]>([]);
  const [addableLoading, setAddableLoading] = createSignal(false);
  // Opening starts a fresh local session from whatever the panel already has
  // staged — leftover selection/editing/new-row/picker state from a previous
  // open must not leak into this one.
  createEffect(
    on(
      () => [props.open],
      () => {
        if (!props.open) return;
        setDraft(props.pendingEdits);
        setSelectedKey(null);
        setEditingKey(null);
        setNewRow(null);
        setPickerOpen(false);
        // Deliberately keyed on `open` alone, same as LookupModal's own prefill
        // effect — `pendingEdits` is read once at open time, so staging more
        // edits in the panel behind an open pop-in can't retrigger a reseed.
      },
    ),
  );
  // Escape closes the "+" list before it closes the pop-in. Bound in the
  // capture phase so it runs before Modal's own document-level listener, and
  // `stopPropagation` there keeps the event from ever reaching it — otherwise
  // one Escape would dismiss both, throwing away the whole session because
  // the user wanted to back out of a list.
  createEffect(
    on(
      () => [props.open, pickerOpen()],
      () => {
        if (!props.open || !pickerOpen()) return;
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key !== "Escape") return;
          ev.stopPropagation();
          setPickerOpen(false);
        };
        document.addEventListener("keydown", onKeyDown, true);
        onCleanup(() => document.removeEventListener("keydown", onKeyDown, true));
      },
    ),
  );
  const copyValue = async (key: string, value: string) => {
    const ok = await copyText(value);
    props.onToast(ok ? `Copied ${key}.` : "Could not reach the clipboard.", ok ? "info" : "error");
  };
  const representativePath = createMemo(() => props.selectedPaths[0] ?? null);
  createEffect(
    on(
      () => [props.open, representativePath(), props.onToast],
      () => {
        if (!props.open || !representativePath()) return;
        setAddableLoading(true);
        api
          .listAddableTags(representativePath())
          .then(setAddable)
          .catch((e) => {
            setAddable([]);
            // Surfaced rather than swallowed: a silent empty list here reads as
            // "the + button does nothing," which is a much harder bug to spot
            // than an error toast pointing at the actual cause.
            props.onToast(String(e), "error");
          })
          .finally(() => setAddableLoading(false));
      },
    ),
  );
  const effectiveRows = createMemo(() => applyExtraEdits(props.rows, draft()));
  const displayRows = createMemo(() =>
    newRow()
      ? [...effectiveRows(), { key: newRow()?.key ?? "", value: "", mixed: false }]
      : effectiveRows(),
  );
  const submitEdit = (key: string, value: string) => {
    const trimmed = value.trim();
    const isNew = newRow()?.key === key;
    if (isNew) setNewRow(null);
    else setEditingKey(null);
    // A new row blurred/submitted without ever being typed into is
    // discarded rather than staged as an empty `Set` — it was never really
    // "added", just previewed.
    if (isNew && !trimmed) return;
    setDraft((prev) => ({ ...prev, [key]: trimmed === "" ? "Clear" : { Set: trimmed } }));
  };
  const cancelEdit = (key: string) => {
    if (newRow()?.key === key) setNewRow(null);
    else setEditingKey(null);
  };
  // The pop-in's "−": removes whatever row is currently selected. No
  // confirmation dialog — like Mp3tag's own grouped +/−, this only ever
  // touches the local draft, and Cancel discards the whole session in one
  // click if it was a mistake.
  //
  // The highlight moves to the row that takes the deleted one's place, or to
  // the new last row when the deleted one was at the bottom. Clearing the
  // selection instead — which is what this did — means clearing several tags
  // in a row costs a click between every keystroke, and Down would restart
  // from the top of the list rather than resume where you were.
  const removeSelected = () => {
    if (!selectedKey()) return;
    const at = displayRows().findIndex((r) => r.key === selectedKey());
    if (newRow()?.key === selectedKey()) setNewRow(null);
    else setDraft((prev) => ({ ...prev, [selectedKey() ?? ""]: "Clear" }));
    if (editingKey() === selectedKey()) setEditingKey(null);
    // Computed against the list *before* the removal, so index `at` is the
    // row below and `at - 1` the row above; `null` only when nothing is left.
    const after = displayRows().filter((r) => r.key !== selectedKey());
    setSelectedKey(after[Math.min(at, after.length - 1)]?.key ?? null);
  };
  // Same keys as the results table behind this pop-in: Up/Down walk the list,
  // Delete/Backspace removes. Disabled while a row is being edited or the "+"
  // list is open — see the hook for why the picker in particular has to win.
  useExtendedTagsKeyboard({
    get keys() {
      return displayRows().map((r) => r.key);
    },
    get selectedKey() {
      return selectedKey();
    },
    get onSelect() {
      return setSelectedKey;
    },
    get onRemove() {
      return removeSelected;
    },
    get enabled() {
      return props.open && !pickerOpen() && editingKey() == null && newRow() == null;
    },
  });
  const formatLabel = createMemo(() =>
    props.formats.length === 0
      ? null
      : props.formats.length === 1
        ? props.formats[0]
        : `Mixed formats (${props.formats.join(", ")})`,
  );
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      innerClassName="modal-card extended-tags-inner"
      title="Extended tags"
    >
      <div class="extended-tags-body">
        {displayRows().length === 0 ? (
          <p class="extended-tags-empty">No extended tags.</p>
        ) : (
          displayRows().map((r) => (
            <ExtendedTagRow
              row={r}
              selected={selectedKey() === r.key}
              editing={editingKey() === r.key || newRow()?.key === r.key}
              onSelect={() => setSelectedKey(r.key)}
              onStartEdit={() => setEditingKey(r.key)}
              onSubmit={(value) => submitEdit(r.key, value)}
              onCancelEdit={() => cancelEdit(r.key)}
              onCopy={() => void copyValue(r.key, r.value)}
            />
          ))
        )}
      </div>

      {/* Inline, not a floating/anchored popover: no "click outside to
                close" listener to race against the click that opened it (that
                race is what made the list flash and disappear), and nothing that
                can end up visually clipped by an ancestor's own layout.
                Backing out therefore has to be explicit, and all three ways are
                offered — the list's own ✕, the + button again, or Escape — because
                the one that seems obvious depends entirely on who is looking. */}
      {pickerOpen() && (
        <AddTagPicker
          addable={addable()}
          loading={addableLoading()}
          existingKeys={new Set(effectiveRows().map((r) => r.key))}
          onClose={() => setPickerOpen(false)}
          onPick={(key) => {
            setPickerOpen(false);
            setNewRow({ key });
            setSelectedKey(key);
          }}
        />
      )}

      <div class="extended-tags-footer">
        <div class="ext-plusminus">
          <IconButton
            icon={<Plus size={13} strokeWidth={1.8} />}
            title={pickerOpen() ? "Close the tag list" : "Add a tag"}
            onClick={() => setPickerOpen((v) => !v)}
          />
          <IconButton
            icon={<Minus size={13} strokeWidth={1.8} />}
            title="Remove the selected tag"
            disabled={selectedKey() == null}
            onClick={removeSelected}
          />
        </div>
        {formatLabel() && <span class="extended-tags-format">{formatLabel()}</span>}
        <div class="extended-tags-footer-spacer" />
        <Button class="btn btn-ghost" type="button" onClick={props.onClose} tone="ghost">
          Cancel
        </Button>
        <Button
          class="btn"
          type="button"
          onClick={() => {
            props.onSave(draft());
            props.onClose();
          }}
          tone="primary"
        >
          OK
        </Button>
      </div>
    </Modal>
  );
}

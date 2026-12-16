import { Button, IconButton } from "@phemios/ui";
import { MapPin, Plus, SquareDashed, X } from "lucide-solid";
import { For, Show } from "solid-js";
import { inks, type Note } from "./model";
import { hz, seconds } from "./geometry";
import { useLanguage } from "./translation";
import { SelectField } from "./SelectField";
import "./Notes.css";

export type Draft = { index: number; note: Note };

export function Notes(props: {
  notes: Note[];
  draft?: Draft;
  duration: number;
  nyquist: number;
  add: () => void;
  edit: (index: number) => void;
  change: (draft?: Draft) => void;
  save: (notes: Note[]) => void;
}) {
  const t = useLanguage();
  const draft = () => props.draft;
  const note = () => draft()!.note;
  const pin = () => note().start === note().end;
  const valid = () =>
    note().start >= 0 &&
    note().start <= note().end &&
    note().end <= props.duration &&
    (note().low == null ||
      (note().low! >= 0 && note().high! >= note().low! && note().high! <= props.nyquist));
  const names = {
    mint: t("Mint", "Menthe"),
    gold: t("Gold", "Or"),
    pink: t("Pink", "Rose"),
    blue: t("Blue", "Bleu"),
  };
  function update(patch: Partial<Note>) {
    props.change({ index: draft()!.index, note: { ...note(), ...patch } });
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!valid()) return;
    const value = {
      ...note(),
      text: note().text.trim() || (pin() ? t("Marker", "Repère") : t("Area", "Zone")),
    };
    const notes = props.notes.slice();
    notes.splice(draft()!.index < 0 ? notes.length : draft()!.index, 1, value);
    props.save(notes);
  }
  function remove(index: number) {
    const current = draft();
    if (current && current.index !== index && current.index >= 0) {
      props.change({
        ...current,
        index: current.index > index ? current.index - 1 : current.index,
      });
    } else if (current?.index === index) props.change();
    props.save(props.notes.filter((_, i) => i !== index));
  }
  const input = (key: "start" | "end" | "low" | "high", label: string, paired?: "end" | "high") => (
    <label>
      {label}
      <input
        type="number"
        step="any"
        min="0"
        required
        max={key === "low" || key === "high" ? props.nyquist : props.duration}
        value={Number(note()[key]?.toFixed(5))}
        onChange={(event) => {
          const value = event.currentTarget.valueAsNumber;
          if (Number.isFinite(value))
            update(paired ? { [key]: value, [paired]: value } : { [key]: value });
        }}
      />
    </label>
  );
  return (
    <section class="inspect-notes">
      <Show when={draft()}>
        <form
          class="inspect-editor"
          onSubmit={submit}
          onKeyDown={(e) => {
            if (e.key === "Escape") props.change();
          }}
        >
          <h3>
            {pin() ? t("Edit marker", "Modifier un repère") : t("Edit area", "Modifier une zone")}
          </h3>
          <label>
            {t("Note", "Note")}
            <input
              ref={(field) => queueMicrotask(() => field.focus())}
              type="text"
              maxLength={100}
              placeholder={t("What did you hear?", "Qu’avez-vous entendu ?")}
              value={note().text}
              onInput={(e) => update({ text: e.currentTarget.value })}
            />
          </label>
          <div class="inspect-bounds">
            {input(
              "start",
              pin() ? t("Time (s)", "Position (s)") : t("Start (s)", "Début (s)"),
              pin() ? "end" : undefined,
            )}
            <Show when={!pin()}>{input("end", t("End (s)", "Fin (s)"))}</Show>
            <Show when={note().low != null}>
              {input(
                "low",
                pin() ? t("Frequency (Hz)", "Fréquence (Hz)") : t("Low (Hz)", "Bas (Hz)"),
                pin() ? "high" : undefined,
              )}
              <Show when={!pin()}>{input("high", t("High (Hz)", "Haut (Hz)"))}</Show>
            </Show>
          </div>
          <SelectField
            inline
            label={t("Colour", "Couleur")}
            choices={inks}
            value={note().ink}
            format={(v) => names[v]}
            onSelect={(ink) => update({ ink })}
          />
          <Show when={!valid()}>
            <span role="alert">{t("Check the bounds.", "Vérifiez les bornes.")}</span>
          </Show>
          <div class="inspect-actions">
            <Button type="submit" tone="primary" disabled={!valid()}>
              {t("Apply", "Valider")}
            </Button>
            <Button onClick={() => props.change()}>{t("Cancel", "Annuler")}</Button>
          </div>
        </form>
      </Show>
      <div class="inspect-line">
        <h3>{t("My notes", "Mes notes")}</h3>
        <IconButton
          icon={<Plus size={18} />}
          size="row"
          label={t("Mark playback position", "Marquer la position de lecture")}
          disabled={!!draft()}
          onClick={props.add}
        />
      </div>
      <For
        each={props.notes}
        fallback={
          <p>
            {t(
              "Place a marker or draw an area on the signal.",
              "Placez un repère ou encadrez une zone sur le graphique.",
            )}
          </p>
        }
      >
        {(n, i) => (
          <div class="inspect-note">
            <button
              type="button"
              class="inspect-jump"
              disabled={!!draft()}
              onClick={() => props.edit(i())}
              style={{ "--ink": "var(--" + n.ink + ")" }}
            >
              {n.start === n.end ? <MapPin size={18} /> : <SquareDashed size={18} />}
              <span>
                {i() + 1} · {n.text}
                <small>
                  {seconds(n.start)}
                  {n.end > n.start ? " – " + seconds(n.end) : ""}
                  {n.low != null
                    ? " · " + hz(n.low) + (n.high !== n.low ? " – " + hz(n.high!) : "")
                    : ""}
                </small>
              </span>
            </button>
            <IconButton
              icon={<X size={18} />}
              size="row"
              tone="danger"
              label={t("Delete note ", "Supprimer la note ") + n.text}
              onClick={() => remove(i())}
            />
          </div>
        )}
      </For>
    </section>
  );
}

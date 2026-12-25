import { createSignal } from "solid-js";

interface Options {
  position: () => number;
  seek: (seconds: number) => void;
  scope: () => unknown;
  disabled?: () => boolean;
}

type RangeEvent = { currentTarget: HTMLInputElement };

/** Keep the preview independent of the playback clock until the range commits. */
export function useSeekSlider(options: Options) {
  const [draft, setDraft] = createSignal<{ scope: unknown; seconds: number }>();

  const position = () => {
    const held = draft();
    return held && held.scope === options.scope() ? held.seconds : options.position();
  };
  const cancel = () => setDraft(undefined);
  const preview = (event: RangeEvent) => {
    const held = draft();
    if (!held || held.scope === options.scope()) {
      setDraft({ scope: options.scope(), seconds: event.currentTarget.valueAsNumber });
    }
  };

  return {
    position,
    events: {
      onPointerDown: (event: RangeEvent) => {
        cancel();
        preview(event);
      },
      onInput: preview,
      onChange: (event: RangeEvent) => {
        const held = draft();
        if (!options.disabled?.() && (!held || held.scope === options.scope())) {
          options.seek(event.currentTarget.valueAsNumber);
        }
        cancel();
      },
      onPointerUp: () => {
        // Releasing at the original position need not emit a native change.
        const held = draft();
        if (held) {
          requestAnimationFrame(() => {
            if (draft() === held) cancel();
          });
        }
      },
      onPointerCancel: cancel,
      onBlur: cancel,
    },
  };
}

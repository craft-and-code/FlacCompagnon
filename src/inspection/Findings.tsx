import { Button } from "@phemios/ui";
import { Activity, AudioLines, ChevronRight, Headphones, TriangleAlert } from "lucide-solid";
import { For, Show } from "solid-js";
import type { Finding } from "./evidence";
import { useLanguage } from "./translation";
import "./Findings.css";

export function Findings(props: {
  items: Finding[];
  active?: Finding;
  choose: (item: Finding) => void;
  listen: () => void;
  next?: () => void;
  hasReport: boolean;
}) {
  const t = useLanguage();
  return (
    <section class="inspect-findings">
      <div class="inspect-line">
        <h3>{t("Inspect", "À examiner")}</h3>
        <span>{props.items.length}</span>
      </div>
      <div class="inspect-events">
        <For each={props.items}>
          {(item) => (
            <button
              type="button"
              aria-pressed={
                props.active?.title === item.title && (item.clip || props.active.time === item.time)
              }
              onClick={() => props.choose(item)}
            >
              <span class="inspect-glyph" classList={{ "inspect-alert": item.warning }}>
                {item.warning ? (
                  <TriangleAlert size={18} />
                ) : item.graph === "waveform" ? (
                  <AudioLines size={18} />
                ) : (
                  <Activity size={18} />
                )}
              </span>
              <span>
                {item.title}
                <small>{item.detail}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          )}
        </For>
      </div>
      <Show when={props.active}>
        {(item) => (
          <div class="inspect-detail">
            <strong>{item().title}</strong>
            <p>{item().help}</p>
            <Show when={item().time != null}>
              <Button icon={<Headphones />} onClick={props.listen}>
                {t("Listen in context", "Écouter le passage")}
              </Button>
            </Show>
            <Show when={item().clip && props.next}>
              <Button onClick={() => props.next?.()}>{t("Next plateau", "Plateau suivant")}</Button>
            </Show>
          </div>
        )}
      </Show>
      <Show when={!props.hasReport}>
        <p>
          {t(
            "Audio only. Open the matching JSON for codec, phase and loudness checks.",
            "Audio seul. Ouvrez le JSON associé pour les contrôles de compression, de phase et de sonie.",
          )}
        </p>
      </Show>
    </section>
  );
}

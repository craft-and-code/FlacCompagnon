import { createSignal, Show, type ParentProps } from "solid-js";
import { Upload } from "lucide-solid";

/** Keep the whole reader available for drops after the initial picker disappears. */
export function ReaderFrame(
  props: ParentProps<{
    loaded: boolean;
    title: string;
    hint: string;
    browse: () => void;
    drop: (data: DataTransfer) => void;
  }>,
) {
  const [dragging, drag] = createSignal(false);
  let depth = 0;
  return (
    <div
      class="reader inspection"
      data-loaded={props.loaded}
      data-dragging={dragging()}
      onDragEnter={(e) => {
        e.preventDefault();
        depth++;
        drag(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        if (--depth <= 0) {
          depth = 0;
          drag(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        drag(false);
        depth = 0;
        if (e.dataTransfer) props.drop(e.dataTransfer);
      }}
    >
      <Show when={!props.loaded}>
        <button class="report-drop" type="button" onClick={props.browse}>
          <Upload size={30} aria-hidden="true" />
          <strong>{props.title}</strong>
          <span>{props.hint}</span>
        </button>
      </Show>
      {props.children}
    </div>
  );
}

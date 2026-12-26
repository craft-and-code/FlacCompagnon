// The empty window: the analysis target with its two native pickers, next to
// the one-file preview and the open-without-analysis targets.
import { Button } from "@phemios/ui";
import { Dropzone } from "./Dropzone";
import "./StartScreen.css";

export interface StartScreenProps {
  overList: boolean;
  overPreview: boolean;
  overTags: boolean;
  onPickFolders: () => void;
  onPickFiles: () => void;
  onPreview: () => void;
  onOpenWithoutAnalysis: () => void;
}
export function StartScreen(props: StartScreenProps) {
  return (
    <div class="start-dropzones">
      <Dropzone
        kind="list"
        dragOver={props.overList}
        onPick={props.onPickFolders}
        actions={
          <>
            <Button onClick={props.onPickFolders}>Choose folders…</Button>
            <Button onClick={props.onPickFiles}>Choose files…</Button>
          </>
        }
      />
      <div class="start-dropzones-side">
        <Dropzone kind="preview" dragOver={props.overPreview} onPick={props.onPreview} />
        <Dropzone kind="tags" dragOver={props.overTags} onPick={props.onOpenWithoutAnalysis} />
      </div>
    </div>
  );
}

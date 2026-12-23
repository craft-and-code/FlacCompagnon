import { Button } from "@phemios/ui";
import { onCleanup } from "solid-js";
import { useLanguage } from "./translation";
import type { Version } from "./versions";
import "./SavedView.css";

export function SavedImage(props: { version: Version; alt?: string; lazy?: boolean; onError?: () => void }) {
  const url = URL.createObjectURL(props.version.image);
  onCleanup(() => URL.revokeObjectURL(url));
  return (
    <img
      src={url}
      alt={props.alt ?? props.version.name}
      loading={props.lazy ? "lazy" : undefined}
      onError={(event) => {
        if (event.currentTarget.isConnected) props.onError?.();
      }}
    />
  );
}

export function SavedView(props: { version: Version; inspect: () => void; onError?: () => void }) {
  const t = useLanguage();
  return (
    <div class="reader-preview">
      <p>
        {props.version.view
          ? t("Saved view · verified audio", "Vue enregistrée · fichier audio vérifié")
          : t(
              "Existing PNG without a verifiable fingerprint.",
              "PNG existant sans empreinte vérifiable.",
            )}
      </p>
      <SavedImage version={props.version} onError={props.onError} />
      <Button onClick={props.inspect}>{t("Inspect the signal", "Examiner le signal")}</Button>
    </div>
  );
}

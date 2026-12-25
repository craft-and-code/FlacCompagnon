import { For, Show } from "solid-js";
import { copyText } from "../clipboard";
import { FileHashCell, Md5Cell } from "../components/ResultCells";
import { analysisWasRun } from "../format";
import { reportedFlacMd5, type Track } from "./evidence";
import { useLanguage } from "./translation";

const fingerprintRows = [
  { field: "file_md5", label: "File MD5", labelFr: "MD5 du fichier" },
  { field: "file_crc32", label: "File CRC32", labelFr: "CRC32 du fichier" },
] as const;

export function TrackIntegrityRows(props: {
  track: Track;
  onToast: (message: string, kind?: "info" | "error") => void;
}) {
  const t = useLanguage();
  const unavailable = () => (
    <td class="c-muted" title={t(
      "Not available for this file or not requested.",
      "Contrôle indisponible ou non demandé pour ce fichier.",
    )}>—</td>
  );
  async function copyFingerprint(label: string, hash: string) {
    const copied = await copyText(hash);
    props.onToast(copied
      ? t(`${label} copied to the clipboard.`, `${label} copié dans le presse-papiers.`)
      : t("Could not reach the clipboard.", "Impossible d’accéder au presse-papiers."),
    copied ? "info" : "error");
  }
  return (
    <>
      <tr>
        <th scope="row">MD5</th>
        <Show when={analysisWasRun(props.track, "flac-md5")} fallback={unavailable()}>
          <Md5Cell m={reportedFlacMd5(props.track) ?? null} />
        </Show>
      </tr>
      <For each={fingerprintRows}>
        {(row) => {
          const label = t(row.label, row.labelFr);
          return (
            <tr>
              <th scope="row">{label}</th>
              <Show when={analysisWasRun(props.track, "fingerprints")} fallback={unavailable()}>
                <FileHashCell
                  hash={props.track[row.field] ?? null}
                  copy={{
                    label: t(`Copy ${label}`, `Copier le ${label}`),
                    run: (value) => void copyFingerprint(label, value),
                  }}
                />
              </Show>
            </tr>
          );
        }}
      </For>
    </>
  );
}

import { render } from "solid-js/web";
import { AutoEqCatalogue } from "../vendor/phemios-ui/AutoEqCatalogue";
import type { EqView } from "../vendor/phemios-ui/equalizer-view";
/** Own IPC response shape: upstream search/data parsing is tested in Aède. */
export function mountCatalogue(root: HTMLElement, reads: unknown[], downloads: unknown[]) {
  const revision = "a".repeat(40);
  return render(
    () => (
      <AutoEqCatalogue
        view={
          {
            autoeq_catalogue: { version: 1, revision, page_size: 50, max_query_bytes: 200 },
            has_impulse: true,
          } as EqView
        }
        channel={0}
        disabled={false}
        label={(text) => text}
        query={async (request) => {
          reads.push(request);
          return JSON.stringify({
            version: 1,
            catalogue: {
              revision,
              query: "example",
              offset: 0,
              page_size: 50,
              total: 1,
              cached: true,
              records: [
                {
                  id: 0,
                  name: "Studio example",
                  measurement: "Example lab on reference rig",
                  provider: "Example lab",
                  source_url: "https://example.invalid/data",
                  target: null,
                },
              ],
            },
          });
        }}
        download={(request) => downloads.push(request)}
      />
    ),
    root,
  );
}

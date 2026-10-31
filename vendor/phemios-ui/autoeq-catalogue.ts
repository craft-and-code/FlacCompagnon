import { createSignal, onCleanup } from "solid-js";
export interface CatalogueRow {
  id: number;
  name: string;
  measurement: string;
  provider: string;
  source_url: string;
  target: string | null;
}
export interface CataloguePage {
  revision: string;
  query: string;
  offset: number;
  page_size: number;
  total: number;
  cached: boolean;
  records: CatalogueRow[];
}
/** Transport shape only. Searching, record identities and source URLs belong to Aède. */
export function parseCatalogue(text: string): CataloguePage {
  if (text.length > 1024 * 1024) throw Error("AutoEq catalogue response is too large.");
  const data = JSON.parse(text),
    page = data?.catalogue;
  const integer = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (
    data?.version !== 1 ||
    typeof page?.revision !== "string" ||
    page.revision.length !== 40 ||
    typeof page.query !== "string" ||
    typeof page.cached !== "boolean" ||
    ![page.offset, page.page_size, page.total].every(integer) ||
    page.page_size < 1 ||
    page.page_size > 100 ||
    !Array.isArray(page.records) ||
    page.records.length > page.page_size ||
    !page.records.every(
      (r: CatalogueRow) =>
        integer(r?.id) &&
        [r?.name, r?.measurement, r?.provider, r?.source_url].every(
          (s) => typeof s === "string" && s.length <= 4096,
        ),
    )
  )
    throw Error("AutoEq catalogue requires the current Aède core.");
  return page;
}
/** Component-local ownership only; cancelled/replaced searches never restore an old selection. */
export function createAutoEqCatalogue(
  request: (operation: Record<string, unknown>) => Promise<string | null>,
) {
  const [query, writeQuery] = createSignal(""),
    [page, setPage] = createSignal<CataloguePage | null>(null),
    [selected, setSelected] = createSignal<number | null>(null),
    [busy, setBusy] = createSignal(false),
    [error, setError] = createSignal("");
  let epoch = 0;
  onCleanup(() => {
    epoch++;
  });
  const setQuery = (text: string) => {
    epoch++;
    writeQuery(text);
    setPage(null);
    setSelected(null);
    setError("");
    setBusy(false);
  };
  const search = async (offset = 0, refresh = false) => {
    const owner = ++epoch;
    setBusy(true);
    setError("");
    setSelected(null);
    try {
      const reply = await request({ action: "autoeq_search", query: query(), offset, refresh });
      if (owner === epoch && reply !== null) setPage(parseCatalogue(reply));
    } catch (failure) {
      if (owner === epoch) setError(String(failure));
    } finally {
      if (owner === epoch) setBusy(false);
    }
  };
  return { query, setQuery, page, selected, setSelected, busy, error, search };
}

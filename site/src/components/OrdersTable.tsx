import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Engine, Filter, SortColumn, TableRow } from "../../../engine/client.ts";
import { count, hourName, longDate, rupees, saveCsv } from "../format.ts";
import { nameOf } from "../story.ts";
import { Icon } from "./Filters.tsx";

const pageSize = 25;
const exportChunk = 20_000;

const clock = (time: number) => {
  const date = new Date(time);
  return hourName(date.getUTCHours()).replace(" ", `:${String(date.getUTCMinutes()).padStart(2, "0")} `);
};

const columns: { key: SortColumn; label: string; number?: boolean; small?: boolean; show: (row: TableRow) => string; save: (row: TableRow) => string | number }[] = [
  { key: "time", label: "Date and time", small: true, show: (row) => `${longDate(new Date(row.time))} ${clock(row.time)}`, save: (row) => new Date(row.time).toISOString().slice(0, 19).replace("T", " ") },
  { key: "bill", label: "Bill", show: (row) => String(row.bill), save: (row) => row.bill },
  { key: "item", label: "Item", small: true, show: (row) => row.item, save: (row) => row.item },
  { key: "category", label: "Menu", show: (row) => row.category, save: (row) => row.category },
  { key: "outlet", label: "Outlet", show: (row) => row.outlet, save: (row) => row.outlet },
  { key: "orderType", label: "Ordered", show: (row) => row.orderType, save: (row) => row.orderType },
  { key: "payment", label: "Paid by", show: (row) => nameOf(row.payment), save: (row) => row.payment },
  { key: "price", label: "Price", number: true, show: (row) => rupees(row.price), save: (row) => row.price },
  { key: "quantity", label: "Quantity", number: true, show: (row) => count(row.quantity), save: (row) => row.quantity },
  { key: "revenue", label: "Total", number: true, small: true, show: (row) => rupees(row.revenue), save: (row) => row.revenue },
];

export function OrdersTable({ engine, filter, loadDetails }: { engine?: Engine; filter: Filter; loadDetails: (engine: Engine) => Promise<void> }) {
  const [near, setNear] = useState(false);
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ column: SortColumn; descending: boolean }>({ column: "time", descending: true });
  const [page, setPage] = useState(0);
  const [visible, setVisible] = useState<SortColumn[]>(columns.map((column) => column.key));
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    if (matchMedia("(max-width: 599px)").matches) setVisible(columns.filter((column) => column.small).map((column) => column.key));
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: "800px" });
    watch.observe(section.current!);
    return () => watch.disconnect();
  }, []);

  const load = () => {
    setState("waiting");
    loadDetails(engine!).then(
      () => setState("ready"),
      () => setState("failed"),
    );
  };
  useEffect(() => {
    if (engine && near) load();
  }, [engine, near]);
  useEffect(() => setPage(0), [filter, search, sort]);

  const result = useMemo(() => {
    if (!engine || state !== "ready") return undefined;
    const found = engine.find({ filter, search, sort: sort.column, descending: sort.descending });
    const at = Math.min(page, Math.max(0, Math.ceil(found / pageSize) - 1));
    return { found, at, rows: engine.rows(at * pageSize, pageSize) };
  }, [engine, state, filter, search, sort, page]);

  const shown = columns.filter((column) => visible.includes(column.key));
  const pages = result ? Math.max(1, Math.ceil(result.found / pageSize)) : 1;
  const save = () => {
    if (!engine || !result) return;
    const found = engine.find({ filter, search, sort: sort.column, descending: sort.descending });
    const rows: (string | number)[][] = [shown.map((column) => column.label)];
    for (let from = 0; from < found; from += exportChunk) for (const row of engine.rows(from, exportChunk)) rows.push(shown.map((column) => column.save(row)));
    saveCsv("burger-town-orders.csv", rows);
  };

  return (
    <section class="panel orders" ref={section} id="orders">
      <h2>See every order</h2>
      <p class="answer">{result ? `${count(result.found)} ${result.found === 1 ? "line matches" : "lines match"}. Each line is one item on a bill.` : "Each line is one item on a bill."}</p>
      <div class="table-tools">
        <label class="search">
          <Icon name="search" />
          <input type="search" placeholder="Item, outlet or bill number" aria-label="Search orders" value={search} onInput={(event) => setSearch(event.currentTarget.value)} />
        </label>
        <details class="columns-menu">
          <summary class="secondary">
            Columns <Icon name="open" />
          </summary>
          <div>
            {columns.map((column) => (
              <label class="option" key={column.key}>
                <input type="checkbox" checked={visible.includes(column.key)} disabled={visible.length === 1 && visible.includes(column.key)} onChange={() => setVisible(visible.includes(column.key) ? visible.filter((key) => key !== column.key) : [...visible, column.key])} />
                <span class="box">
                  <Icon name="check" />
                </span>
                <span class="option-name">{column.label}</span>
              </label>
            ))}
          </div>
        </details>
        <button type="button" class="secondary" disabled={!result?.found} onClick={save}>
          <Icon name="download" />
          Save as CSV
        </button>
      </div>
      {state === "failed" ? (
        <p class="message">
          The orders could not load. Check your connection.{" "}
          <button type="button" class="text-button" onClick={load}>
            Try again
          </button>
        </p>
      ) : !result ? (
        <p class="message">Getting the orders ready.</p>
      ) : result.found === 0 ? (
        <p class="message">
          Nothing matches{search.trim() ? ` “${search.trim()}”` : ""}.{" "}
          {search && (
            <button type="button" class="text-button" onClick={() => setSearch("")}>
              Clear the search
            </button>
          )}
        </p>
      ) : (
        <>
          <div class="scroll" tabIndex={0} role="region" aria-label="Orders">
            <table>
              <thead>
                <tr>
                  {shown.map((column) => (
                    <th scope="col" class={column.number ? "number" : ""} key={column.key} aria-sort={sort.column === column.key ? (sort.descending ? "descending" : "ascending") : undefined}>
                      <button type="button" onClick={() => setSort({ column: column.key, descending: sort.column === column.key ? !sort.descending : Boolean(column.number || column.key === "time") })}>
                        {column.label}
                        <Icon name="open" />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={`${row.bill}${row.item}`}>
                    {shown.map((column) => (
                      <td class={column.number ? "number" : ""} key={column.key}>
                        {column.show(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div class="pages">
            <button type="button" class="secondary" disabled={result.at === 0} onClick={() => setPage(result.at - 1)}>
              Back
            </button>
            <span>
              Page {count(result.at + 1)} of {count(pages)}
            </span>
            <button type="button" class="secondary" disabled={result.at >= pages - 1} onClick={() => setPage(result.at + 1)}>
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}

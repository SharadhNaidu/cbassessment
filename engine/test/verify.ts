import { readFile } from "node:fs/promises";
import path from "node:path";
import { dataDir, databasePath, openDatabase } from "../../server/src/db.ts";

type Exports = {
  memory: WebAssembly.Memory;
  create(orders: number, lines: number, days: number): number;
  pointer(engine: number, buffer: number): number;
  load_core(engine: number, items: number): number;
  load_details(engine: number): number;
  refresh(engine: number, from: number, to: number): void;
  arrange(engine: number, column: number, descending: number, divide: number, modulo: number, from: number, to: number, firstBill: number, lastBill: number): number;
};
type Filter = { outlets?: string[]; types?: string[]; payments?: string[]; categories?: string[]; items?: string[]; hours?: number[]; from: number; to: number };

const publicDir = path.join(dataDir, "public");
const manifest = JSON.parse(await readFile(path.join(publicDir, "manifest.json"), "utf8"));
const wasm = await readFile(path.join(import.meta.dirname, "../target/wasm32-unknown-unknown/release/engine.wasm"));
const { outlets, orderTypes, payments, menu, quantities, firstBill, orders, lines, days } = manifest;
const items: string[] = menu.map((entry: { item: string }) => entry.item);
const categories: string[] = [...new Set<string>(menu.map((entry: { category: string }) => entry.category))].sort();
const channels = outlets.length * orderTypes.length * payments.length;

async function load(core: Uint8Array, details: Uint8Array) {
  const { instance } = await WebAssembly.instantiate(wasm);
  const api = instance.exports as unknown as Exports;
  const engine = api.create(orders, lines, days);
  const bytes = (buffer: number, length: number) => new Uint8Array(api.memory.buffer, api.pointer(engine, buffer), length);
  const words = (buffer: number, length: number) => new Uint32Array(api.memory.buffer, api.pointer(engine, buffer), length);
  bytes(0, core.length).set(core);
  bytes(1, details.length).set(details);
  menu.forEach((entry: { category: string; price: number }, i: number) => {
    words(2, 256)[i] = entry.price;
    bytes(3, 256).fill(1 << categories.indexOf(entry.category), i * quantities, (i + 1) * quantities);
  });
  const started = performance.now();
  const coreLoaded = api.load_core(engine, menu.length) === 1;
  const middle = performance.now();
  const detailsLoaded = coreLoaded && api.load_details(engine) === 1;
  return { api, engine, bytes, words, coreLoaded, detailsLoaded, coreMs: middle - started, detailsMs: performance.now() - middle };
}

const core = await readFile(path.join(publicDir, manifest.core.file));
const details = await readFile(path.join(publicDir, manifest.details.file));
const { api, engine, bytes, words, coreLoaded, detailsLoaded, coreMs, detailsMs } = await load(core, details);
if (!coreLoaded || !detailsLoaded) throw new Error("The engine rejected the packed files");

const channelParts = (channel: number) => ({
  outlet: outlets[Math.floor(channel / (orderTypes.length * payments.length))],
  type: orderTypes[Math.floor(channel / payments.length) % orderTypes.length],
  payment: payments[channel % payments.length],
});
const has = <T>(chosen: T[] | undefined, value: T) => !chosen || chosen.includes(value);

function apply(filter: Filter) {
  for (let i = 0; i < channels; i++) {
    const { outlet, type, payment } = channelParts(i);
    bytes(4, 256)[i] = Number(has(filter.outlets, outlet) && has(filter.types, type) && has(filter.payments, payment));
  }
  menu.forEach((entry: { item: string; category: string }, i: number) =>
    bytes(5, 256).fill(Number(has(filter.items, entry.item) && has(filter.categories, entry.category)), i * quantities, (i + 1) * quantities),
  );
  for (let hour = 0; hour < 24; hour++) bytes(6, 24)[hour] = Number(has(filter.hours, hour));
}

function read() {
  const all = words(9, 4 + (days + 24 + 256) * 3 + 512);
  const triple = (start: number, i: number) => Array.from(all.subarray(start + i * 3, start + i * 3 + 3));
  const dayStart = 4;
  const hourStart = dayStart + days * 3;
  const channelStart = hourStart + 72;
  const codeStart = channelStart + 768;
  const setStart = codeStart + 256;
  const group = (names: (string | number)[], values: [string | number, number[]][]) => {
    const sums = new Map(names.map((name) => [name, [0, 0, 0]]));
    for (const [name, value] of values) value.forEach((amount, i) => (sums.get(name)![i]! += amount));
    return [...sums].filter(([, value]) => value[1]! > 0).map(([name, value]) => [name, ...value]);
  };
  const channelRows = Array.from({ length: channels }, (_, i) => ({ ...channelParts(i), value: triple(channelStart, i) }));
  const itemRows = items.map((item, i) => {
    const value = [0, 0, 0];
    for (let q = 0; q < quantities; q++) {
      const count = all[codeStart + i * quantities + q]!;
      value[0]! += count * (q + 1) * menu[i].price;
      value[1]! += count;
      value[2]! += count * (q + 1);
    }
    return [item, value] as [string, number[]];
  });
  const categoryRows = categories.map((category, bit) => {
    const value = [0, 0, 0];
    itemRows.forEach(([, amounts], i) => {
      if (menu[i].category === category) [value[0]! += amounts[0]!, value[2]! += amounts[2]!];
    });
    for (let set = 0; set < 256; set++) if (set & (1 << bit)) value[1]! += all[setStart + set]!;
    return [category, value] as [string, number[]];
  });
  const range = (length: number) => Array.from({ length }, (_, i) => i);
  return [
    [Array.from(all.subarray(0, 4))],
    group(range(days), range(days).map((i) => [i, triple(dayStart, i)])),
    group(range(24), range(24).map((i) => [i, triple(hourStart, i)])),
    group(outlets, channelRows.map((row) => [row.outlet, row.value])),
    group(orderTypes, channelRows.map((row) => [row.type, row.value])),
    group(payments, channelRows.map((row) => [row.payment, row.value])),
    group(items, itemRows),
    group(categories, categoryRows),
  ];
}

const db = await openDatabase(databasePath, { readOnly: true });
const dayOf = `date_diff('day', date '${manifest.firstDay}', ordered_at::date)`;
await db.run(`create temp table flat as select bill_no, item, category, price, quantity, quantity * price as revenue, outlet, order_type, payment, ordered_at, ${dayOf}::integer as day, hour(ordered_at)::integer as hour, (epoch(ordered_at) - epoch(date '${manifest.firstDay}'))::integer as time from order_items join orders using (bill_no) join menu_items using (item)`);

const text = (values: (string | number)[]) => values.map((value) => (typeof value === "number" ? value : `'${value.replaceAll("'", "''")}'`)).join(",");
function where(filter: Filter): string {
  const parts = [`day between ${filter.from} and ${filter.to}`];
  for (const [column, chosen] of [["outlet", filter.outlets], ["order_type", filter.types], ["payment", filter.payments], ["category", filter.categories], ["item", filter.items], ["hour", filter.hours]] as const) {
    if (chosen) parts.push(chosen.length ? `${column} in (${text(chosen)})` : "false");
  }
  return parts.join(" and ");
}
const measures = "coalesce(sum(revenue), 0) as revenue, count(distinct bill_no) as orders, coalesce(sum(quantity), 0) as units";

let seed = Number(process.env.SEED ?? 1);
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const below = (limit: number) => Math.floor(random() * limit);
const some = <T>(values: T[], chance = 0.5): T[] | undefined => (random() < 0.5 ? undefined : values.filter(() => random() < chance));
function randomFilter(): Filter {
  const from = random() < 0.4 ? 0 : below(days);
  const to = random() < 0.4 ? days - 1 : Math.min(days - 1, from + below(120));
  return { outlets: some(outlets), types: some(orderTypes, 0.7), payments: some(payments, 0.7), categories: some(categories), items: random() < 0.8 ? undefined : some(items, 0.3), hours: random() < 0.7 ? undefined : some(Array.from({ length: 24 }, (_, i) => i)), from, to };
}

const failures: string[] = [];
const same = (label: string, actual: unknown, wanted: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) failures.push(`${label}\n  engine   ${JSON.stringify(actual)?.slice(0, 160)}\n  database ${JSON.stringify(wanted)?.slice(0, 160)}`);
};

const rounds = Number(process.env.ROUNDS ?? 200);
const edges: Filter[] = [{ from: 0, to: days - 1 }, { from: 0, to: 0 }, { from: days - 1, to: days - 1 }, { from: 0, to: days - 1, outlets: [] }, { from: 0, to: days - 1, categories: [] }, { from: 0, to: days - 1, types: ["Dine-In"], payments: ["SwiggyPay"] }, { from: 9, to: 3 }, { from: 0, to: days + 50 }];
const filters = [...edges, ...Array.from({ length: rounds }, randomFilter)];
const refreshTimes: number[] = [];
let compared = 0;
let empty = 0;
for (const filter of filters) {
  apply(filter);
  const started = performance.now();
  api.refresh(engine, filter.from, filter.to);
  refreshTimes.push(performance.now() - started);
  const actual = read();
  const clause = where(filter);
  const grouped = async (key: string) => (await db.query(`select ${key} as key, ${measures} from flat where ${clause} group by 1 order by 1`)).map((row) => [row.key, row.revenue, row.orders, row.units]);
  const [total] = await db.query(`select ${measures}, count(*) as "records" from flat where ${clause}`);
  if (total!.orders === 0) empty++;
  const wanted = [[[total!.revenue, total!.orders, total!.units, total!.records]], ...(await Promise.all(["day", "hour", "outlet", "order_type", "payment", "item", "category"].map(grouped)))];
  actual.forEach((part, i) => same(`grouping ${i} for ${JSON.stringify(filter)}`, part, wanted[i]));
  compared += actual.length;
}

const perOutlet = orderTypes.length * payments.length;
const columns: [string, number, number, number][] = [["ordered_at", 0, 1, 0], ["bill_no", 1, 1, 0], ["item", 2, 1, 0], ["category", 3, 1, 0], ["price", 4, 1, 0], ["quantity", 5, 1, 0], ["revenue", 6, 1, 0], ["outlet", 7, perOutlet, 0], ["order_type", 7, payments.length, orderTypes.length], ["payment", 7, 1, payments.length]];
const searches = ["", "", "burger", "coke", "whitefield", "7001", String(firstBill + 4242), "zzz", "o", "6", "8", "81", "9"];
const arrangeTimes: number[] = [];
let pages = 0;
for (let round = 0; round < Math.max(columns.length * 2, rounds / 2); round++) {
  const [name, column, divide, modulo] = columns[round % columns.length]!;
  const descending = Math.floor(round / columns.length) % 2;
  const search = searches[below(searches.length)]!;
  const filter = round < columns.length * 2 ? { from: 0, to: days - 1 } : randomFilter();
  apply(filter);
  const hit = (value: string) => Number(value.toLowerCase().includes(search));
  for (let i = 0; i < channels; i++) bytes(7, 256)[i] = hit(channelParts(i).outlet);
  items.forEach((item, i) => bytes(8, 256).fill(hit(item), i * quantities, (i + 1) * quantities));
  let billFrom = 1;
  let billTo = 0;
  if (/^\d{1,6}$/.test(search)) {
    const scale = 10 ** (6 - search.length);
    const last = (Number(search) + 1) * scale - 1 - firstBill;
    if (last >= 0) {
      billFrom = Math.max(0, Number(search) * scale - firstBill);
      billTo = last;
    }
  }
  const started = performance.now();
  const count = api.arrange(engine, column, descending, divide, modulo, filter.from, filter.to, billFrom, billTo);
  arrangeTimes.push(performance.now() - started);
  const matches = search === "" ? "true" : `(contains(lower(item), '${search}') or contains(lower(outlet), '${search}')${/^\d+$/.test(search) ? ` or starts_with(bill_no::text, '${search}')` : ""})`;
  const clause = `${where(filter)} and ${matches}`;
  const offset = count > 25 ? below(count - 25) : 0;
  const rows = Array.from(words(10, count).subarray(offset, offset + 25), (line) => {
    const order = words(12, lines)[line]!;
    const code = bytes(11, lines)[line]!;
    const { outlet, type, payment } = channelParts(bytes(13, orders)[order]!);
    const entry = menu[Math.floor(code / quantities)];
    return [words(14, orders)[order]! + firstBill, words(15, orders)[order], entry.item, entry.category, entry.price, (code % quantities) + 1, outlet, type, payment];
  });
  const wanted = await db.query(`select bill_no, time, item, category, price, quantity, outlet, order_type, payment from flat where ${clause} order by ${name} ${descending ? "desc" : "asc"}, ordered_at desc, bill_no desc, item limit 25 offset ${offset}`);
  const [total] = await db.query(`select count(*) as found from flat where ${clause}`);
  const label = `table ${name} ${descending ? "desc" : "asc"} search "${search}" offset ${offset}`;
  same(`${label} count`, count, total!.found);
  same(label, rows, wanted.map((row) => Object.values(row)));
  pages++;
}

apply({ from: 0, to: days - 1 });
bytes(8, 256).fill(1);
let ordered = 0;
for (const [name, column, descending] of [["ordered_at", 0, 1], ["ordered_at", 0, 0], ["revenue", 6, 1]] as const) {
  const count = api.arrange(engine, column, descending, 1, 0, 0, days - 1, 1, 0);
  const wanted = await db.query(`select bill_no, item from flat order by ${name} ${descending ? "desc" : "asc"}, ordered_at desc, bill_no desc, item`);
  const rows = words(10, count);
  const wrong = wanted.findIndex((row, i) => {
    const line = rows[i]!;
    return row.bill_no !== words(14, orders)[words(12, lines)[line]!]! + firstBill || row.item !== items[Math.floor(bytes(11, lines)[line]! / quantities)];
  });
  same(`full order by ${name} ${descending}`, [count, wrong], [lines, -1]);
  ordered += count;
}
db.close();

const damaged = [
  ["core with an impossible item", (bad: Uint8Array) => (bad[orders * 4 + 7] = 250), 0],
  ["core with a wrong order size", (bad: Uint8Array) => (bad[orders * 3 + 7]! += 1), 0],
  ["core with a day past the end", (bad: Uint8Array) => (bad[9] = 255), 0],
  ["details with an impossible time", (bad: Uint8Array) => (bad[orders * 4 + 7] = 200), 1],
] as const;
for (const [name, damage, file] of damaged) {
  const copies = [Uint8Array.from(core), Uint8Array.from(details)] as const;
  damage(copies[file]);
  const result = await load(...copies);
  if (result.coreLoaded && result.detailsLoaded) failures.push(`accepted damaged file: ${name}`);
}

const summary = (times: number[]) => {
  const sorted = times.toSorted((a, b) => a - b);
  return `median ${sorted[sorted.length >> 1]!.toFixed(2)} ms, slowest ${sorted.at(-1)!.toFixed(2)} ms`;
};
console.log(`filters ${filters.length} (${empty} with no results), groupings compared ${compared}, table pages compared ${pages}, rows checked in full order ${ordered}, damaged files tried ${damaged.length}`);
console.log(`unpack ${coreMs.toFixed(1)} ms, details ${detailsMs.toFixed(1)} ms, refresh ${summary(refreshTimes)}, table ${summary(arrangeTimes)}, engine ${(wasm.length / 1024).toFixed(1)} KB`);
if (failures.length) {
  console.error(`${failures.length} failures\n${failures.slice(0, 6).join("\n")}`);
  process.exitCode = 1;
} else console.log("all answers match the database");

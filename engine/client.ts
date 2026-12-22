export type Manifest = {
  firstDay: string;
  days: number;
  firstBill: number;
  orders: number;
  lines: number;
  quantities: number;
  outlets: string[];
  orderTypes: string[];
  payments: string[];
  menu: { item: string; category: string; price: number }[];
};

export type Filter = {
  from?: number;
  to?: number;
  outlets?: string[];
  orderTypes?: string[];
  payments?: string[];
  categories?: string[];
  items?: string[];
  hours?: number[];
  weekdays?: number[];
};

export type Group<Key = string> = { key: Key; revenue: number; orders: number; units: number };

export type Summary = {
  totals: { records: number; orders: number; revenue: number; units: number };
  days: Group[];
  hours: Group<number>[];
  outlets: Group[];
  orderTypes: Group[];
  payments: Group[];
  categories: Group[];
  items: Group[];
};

export type SortColumn = "time" | "bill" | "item" | "category" | "price" | "quantity" | "revenue" | "outlet" | "orderType" | "payment";

export type TableQuery = { filter?: Filter; search?: string; sort?: SortColumn; descending?: boolean };

export type TableRow = {
  bill: number;
  time: number;
  item: string;
  category: string;
  price: number;
  quantity: number;
  revenue: number;
  outlet: string;
  orderType: string;
  payment: string;
};

type Exports = {
  memory: WebAssembly.Memory;
  create(orders: number, lines: number, days: number): number;
  pointer(engine: number, buffer: number): number;
  load_core(engine: number, items: number): number;
  load_details(engine: number): number;
  refresh(engine: number, from: number, to: number): void;
  arrange(engine: number, column: number, descending: number, divide: number, modulo: number, from: number, to: number, firstBill: number, lastBill: number): number;
};

const buffers = {
  core: 0,
  details: 1,
  prices: 2,
  categories: 3,
  channels: 4,
  codes: 5,
  hours: 6,
  searchChannels: 7,
  searchCodes: 8,
  results: 9,
  rows: 10,
  lineCode: 11,
  lineOrder: 12,
  orderChannel: 13,
  orderBill: 14,
  orderTime: 15,
  dates: 16,
} as const;

const codeSlots = 256;
const hourSlots = 24;
const measures = 3;
const totalSlots = 4;
const billDigits = 6;

export async function createEngine(wasm: BufferSource, manifest: Manifest, core: Uint8Array) {
  const { instance } = await WebAssembly.instantiate(wasm);
  const api = instance.exports as unknown as Exports;
  const { outlets, orderTypes, payments, menu, quantities, orders, lines, days, firstBill } = manifest;
  const engine = api.create(orders, lines, days);
  const categories = [...new Set(menu.map((entry) => entry.category))].sort();
  const channelCount = outlets.length * orderTypes.length * payments.length;
  const start = Date.parse(`${manifest.firstDay}T00:00:00Z`);
  const dayKeys = Array.from({ length: days }, (_, day) => new Date(start + day * 86_400_000).toISOString().slice(0, 10));
  let detailsLoaded = false;
  let found = 0;

  const bytes = (buffer: number, length: number) => new Uint8Array(api.memory.buffer, api.pointer(engine, buffer), length);
  const words = (buffer: number, length: number) => new Uint32Array(api.memory.buffer, api.pointer(engine, buffer), length);
  const outletOf = (channel: number) => Math.floor(channel / (orderTypes.length * payments.length));
  const orderTypeOf = (channel: number) => Math.floor(channel / payments.length) % orderTypes.length;
  const paymentOf = (channel: number) => channel % payments.length;
  const allows = <T>(chosen: T[] | undefined, value: T) => !chosen || chosen.includes(value);

  const columns: Record<SortColumn, [column: number, divide: number, modulo: number]> = {
    time: [0, 1, 0],
    bill: [1, 1, 0],
    item: [2, 1, 0],
    category: [3, 1, 0],
    price: [4, 1, 0],
    quantity: [5, 1, 0],
    revenue: [6, 1, 0],
    outlet: [7, orderTypes.length * payments.length, 0],
    orderType: [7, payments.length, orderTypes.length],
    payment: [7, 1, payments.length],
  };

  function load(buffer: number, data: Uint8Array, length: number, name: string): void {
    if (data.length !== length) throw new Error(`The ${name} file has ${data.length} bytes, expected ${length}`);
    bytes(buffer, length).set(data);
  }

  function setCodes(buffer: number, allowed: (entry: Manifest["menu"][number]) => boolean): void {
    const codes = bytes(buffer, codeSlots);
    menu.forEach((entry, i) => codes.fill(Number(allowed(entry)), i * quantities, (i + 1) * quantities));
  }

  function applyFilter(filter: Filter): { from: number; to: number } {
    const channels = bytes(buffers.channels, codeSlots);
    for (let channel = 0; channel < channelCount; channel++) {
      channels[channel] = Number(
        allows(filter.outlets, outlets[outletOf(channel)]!) &&
          allows(filter.orderTypes, orderTypes[orderTypeOf(channel)]!) &&
          allows(filter.payments, payments[paymentOf(channel)]!),
      );
    }
    setCodes(buffers.codes, (entry) => allows(filter.items, entry.item) && allows(filter.categories, entry.category));
    const hours = bytes(buffers.hours, hourSlots);
    for (let hour = 0; hour < hourSlots; hour++) hours[hour] = Number(allows(filter.hours, hour));
    const dates = bytes(buffers.dates, days);
    for (let day = 0; day < days; day++) dates[day] = Number(allows(filter.weekdays, weekdayOf(manifest.firstDay, day)));
    const from = Math.max(0, filter.from ?? 0);
    const to = Math.min(days - 1, filter.to ?? days - 1);
    return from <= to ? { from, to } : { from: days, to: days };
  }

  function billRange(search: string): [number, number] {
    const nothing: [number, number] = [1, 0];
    if (!/^\d+$/.test(search) || search.length > billDigits) return nothing;
    const scale = 10 ** (billDigits - search.length);
    const first = Number(search) * scale - firstBill;
    const last = first + scale - 1;
    return last < 0 ? nothing : [Math.max(0, first), last];
  }

  function group<Key>(keys: Key[], fill: (sums: Group<Key>[]) => void): Group<Key>[] {
    const sums = keys.map((key) => ({ key, revenue: 0, orders: 0, units: 0 }));
    fill(sums);
    return sums.filter((sum) => sum.orders > 0);
  }

  setCodes(buffers.codes, () => true);
  load(buffers.core, core, orders * 4 + lines * 2, "core");
  const prices = words(buffers.prices, codeSlots);
  const categoryBits = bytes(buffers.categories, codeSlots);
  menu.forEach((entry, i) => {
    prices[i] = entry.price;
    categoryBits.fill(1 << categories.indexOf(entry.category), i * quantities, (i + 1) * quantities);
  });
  if (api.load_core(engine, menu.length) !== 1) throw new Error("The core file could not be read");

  return {
    categories,

    loadDetails(details: Uint8Array): void {
      if (detailsLoaded) return;
      load(buffers.details, details, orders * 5, "details");
      if (api.load_details(engine) !== 1) throw new Error("The details file could not be read");
      detailsLoaded = true;
    },

    summarise(filter: Filter = {}): Summary {
      const { from, to } = applyFilter(filter);
      api.refresh(engine, from, to);
      const dayStart = totalSlots;
      const hourStart = dayStart + days * measures;
      const channelStart = hourStart + hourSlots * measures;
      const codeStart = channelStart + codeSlots * measures;
      const setStart = codeStart + codeSlots;
      const results = words(buffers.results, setStart + codeSlots);

      const add = (sum: Group<unknown>, at: number) => {
        sum.revenue += results[at]!;
        sum.orders += results[at + 1]!;
        sum.units += results[at + 2]!;
      };
      const direct = <Key>(keys: Key[], at: number) => group(keys, (sums) => sums.forEach((sum, i) => add(sum, at + i * measures)));
      const byChannel = (keys: string[], part: (channel: number) => number) =>
        group(keys, (sums) => {
          for (let channel = 0; channel < channelCount; channel++) add(sums[part(channel)]!, channelStart + channel * measures);
        });
      const items = menu.map((entry, i) => {
        const sum = { key: entry.item, revenue: 0, orders: 0, units: 0 };
        for (let quantity = 1; quantity <= quantities; quantity++) {
          const count = results[codeStart + i * quantities + quantity - 1]!;
          sum.orders += count;
          sum.units += count * quantity;
        }
        sum.revenue = sum.units * entry.price;
        return sum;
      });

      return {
        totals: { records: results[3]!, orders: results[1]!, revenue: results[0]!, units: results[2]! },
        days: direct(dayKeys, dayStart),
        hours: direct(Array.from({ length: hourSlots }, (_, hour) => hour), hourStart),
        outlets: byChannel(outlets, outletOf),
        orderTypes: byChannel(orderTypes, orderTypeOf),
        payments: byChannel(payments, paymentOf),
        categories: group(categories, (sums) => {
          items.forEach((item, i) => {
            const sum = sums[categories.indexOf(menu[i]!.category)]!;
            sum.revenue += item.revenue;
            sum.units += item.units;
          });
          for (let set = 1; set < codeSlots; set++) {
            sums.forEach((sum, bit) => {
              if (set & (1 << bit)) sum.orders += results[setStart + set]!;
            });
          }
        }),
        items: items.filter((item) => item.orders > 0),
      };
    },

    find({ filter = {}, search = "", sort = "time", descending = true }: TableQuery = {}): number {
      if (!detailsLoaded) throw new Error("The table needs the details file");
      const { from, to } = applyFilter(filter);
      const text = search.trim().toLowerCase();
      const outletHits = bytes(buffers.searchChannels, codeSlots);
      for (let channel = 0; channel < channelCount; channel++) outletHits[channel] = Number(outlets[outletOf(channel)]!.toLowerCase().includes(text));
      setCodes(buffers.searchCodes, (entry) => entry.item.toLowerCase().includes(text));
      const [column, divide, modulo] = columns[sort];
      found = api.arrange(engine, column, Number(descending), divide, modulo, from, to, ...billRange(text));
      return found;
    },

    rows(offset: number, limit: number): TableRow[] {
      const chosen = words(buffers.rows, found).subarray(offset, offset + limit);
      const lineCode = bytes(buffers.lineCode, lines);
      const lineOrder = words(buffers.lineOrder, lines);
      const orderChannel = bytes(buffers.orderChannel, orders);
      const orderBill = words(buffers.orderBill, orders);
      const orderTime = words(buffers.orderTime, orders);
      return Array.from(chosen, (line) => {
        const code = lineCode[line]!;
        const order = lineOrder[line]!;
        const channel = orderChannel[order]!;
        const entry = menu[Math.floor(code / quantities)]!;
        const quantity = (code % quantities) + 1;
        return {
          bill: orderBill[order]! + firstBill,
          time: start + orderTime[order]! * 1000,
          item: entry.item,
          category: entry.category,
          price: entry.price,
          quantity,
          revenue: entry.price * quantity,
          outlet: outlets[outletOf(channel)]!,
          orderType: orderTypes[orderTypeOf(channel)]!,
          payment: payments[paymentOf(channel)]!,
        };
      });
    },
  };
}

export type Engine = Awaited<ReturnType<typeof createEngine>>;

export type Measure = "sales" | "orders" | "items" | "average";
export type Grouping = "day" | "week" | "month" | "weekday" | "hour" | "outlet" | "category" | "item" | "orderType" | "payment";
export type Split = "outlet" | "category" | "item" | "orderType" | "payment";
export type Shape = "line" | "column" | "bar" | "donut" | "table" | "number";
export type Period = { from: number; to: number };
export type Lead = "high" | "low" | "trend";
export type Chart = { lead?: Lead; focus?: string[]; plain?: boolean; measure: Measure; by: Grouping; split?: Split; periods?: Period[]; sides?: Filter[]; shape: Shape; perDay: boolean; filter: Filter };
export type ChartSeries = { name: string; filter: Filter; period?: Period; values: (number | null)[]; total: number | null; days: number };
export type ChartData = { keys: string[]; series: ChartSeries[] };

export const measureNames: Measure[] = ["sales", "orders", "items", "average"];
export const groupingNames: Grouping[] = ["day", "week", "month", "weekday", "hour", "outlet", "category", "item", "orderType", "payment"];
export const splitNames: Split[] = ["outlet", "category", "item", "orderType", "payment"];
export const seriesLimit = 7;

const shapeNames: Shape[] = ["line", "column", "bar", "donut", "table", "number"];
const calendar: Grouping[] = ["day", "week", "month"];
const oneValuePerOrder: Grouping[] = ["outlet", "orderType", "payment"];
const filterLists = { outlet: "outlets", category: "categories", item: "items", orderType: "orderTypes", payment: "payments" } as const;
const summaryLists = { outlet: "outlets", category: "categories", item: "items", orderType: "orderTypes", payment: "payments" } as const;

export const menuCategories = (manifest: Manifest) => [...new Set(manifest.menu.map((entry) => entry.category))].sort();

function namesOf(manifest: Manifest, part: Split): string[] {
  if (part === "category") return menuCategories(manifest);
  if (part === "item") return manifest.menu.map((entry) => entry.item);
  return manifest[summaryLists[part] as "outlets" | "orderTypes" | "payments"];
}

export const comparesDates = ({ periods, sides }: Pick<Chart, "periods" | "sides">) => Boolean(periods) || Boolean(sides?.some((side) => side.from !== sides[0]!.from || side.to !== sides[0]!.to));

export function shapesFor({ measure, by, split, periods, sides }: Omit<Chart, "shape">): Shape[] {
  if (calendar.includes(by)) return by === "day" ? ["line", "table", "number"] : ["line", "column", "table", "number"];
  if (by === "hour" || by === "weekday") return ["column", "line", "table", "number"];
  const adds = measure === "sales" || measure === "items" || (measure === "orders" && oneValuePerOrder.includes(by));
  return !split && !periods && !sides && adds && by !== "item" ? ["bar", "donut", "table", "number"] : ["bar", "table", "number"];
}

export function splitValues(manifest: Manifest, split: Split, filter: Filter): string[] {
  const chosen = filter[filterLists[split]];
  const names = namesOf(manifest, split);
  if (chosen) return names.filter((name) => chosen.includes(name));
  if (split === "item" && filter.categories) return manifest.menu.filter((entry) => filter.categories!.includes(entry.category)).map((entry) => entry.item);
  return names;
}

export function tidyChart(manifest: Manifest, chart: Chart): Chart {
  const tidy = { ...chart };
  if (tidy.sides && tidy.sides.length < 2) {
    tidy.filter = tidy.sides[0] ?? tidy.filter;
    delete tidy.sides;
  }
  if (tidy.sides) {
    delete tidy.split;
    delete tidy.periods;
  }
  if (tidy.periods && tidy.periods.length < 2) delete tidy.periods;
  if (tidy.periods) delete tidy.split;
  if (comparesDates(tidy) && (tidy.by === "week" || tidy.by === "month")) tidy.by = "day";
  if (tidy.split) {
    const size = splitValues(manifest, tidy.split, tidy.filter).length;
    if (tidy.split === tidy.by || size < 2 || size > seriesLimit) delete tidy.split;
  }
  if (tidy.measure === "average") tidy.perDay = false;
  const shapes = shapesFor(tidy);
  if (!shapes.includes(tidy.shape)) tidy.shape = shapes[0]!;
  return tidy;
}

export class InvalidChart extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function oneOf<T extends string>(allowed: readonly T[], value: unknown, name: string): T {
  if (!allowed.includes(value as T)) throw new InvalidChart(`${name} must be one of: ${allowed.join(", ")}`);
  return value as T;
}

export function readPeriod(manifest: Manifest, from: unknown, to: unknown): Period {
  if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 0 || (to as number) >= manifest.days || (from as number) > (to as number)) throw new InvalidChart("The dates are outside the data");
  return { from: from as number, to: to as number };
}

export function readFilter(manifest: Manifest, input: unknown): Filter {
  if (!isRecord(input)) throw new InvalidChart("The filter is not valid");
  const filter: Filter = {};
  for (const part of splitNames) {
    const key = filterLists[part];
    const chosen = input[key];
    if (chosen === undefined || chosen === null) continue;
    const names = namesOf(manifest, part);
    if (!Array.isArray(chosen)) throw new InvalidChart(`${key} must be a list`);
    const unknown = chosen.filter((name) => !names.includes(name));
    if (unknown.length) throw new InvalidChart(`Unknown ${key}: ${unknown.slice(0, 5).join(", ")}`);
    const kept = names.filter((name) => chosen.includes(name));
    if (kept.length && kept.length < names.length) filter[key] = kept;
  }
  if (input.hours !== undefined && input.hours !== null) {
    if (!Array.isArray(input.hours) || input.hours.some((hour) => !Number.isInteger(hour) || hour < 0 || hour >= hourSlots)) throw new InvalidChart("hours must be whole numbers from 0 to 23");
    const hours = [...new Set(input.hours as number[])].sort((a, b) => a - b);
    if (hours.length && hours.length < hourSlots) filter.hours = hours;
  }
  if (input.weekdays !== undefined && input.weekdays !== null) {
    if (!Array.isArray(input.weekdays) || input.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new InvalidChart("weekdays must be whole numbers from 0 for Monday to 6 for Sunday");
    const weekdays = [...new Set(input.weekdays as number[])].sort((a, b) => a - b);
    if (weekdays.length && weekdays.length < 7) filter.weekdays = weekdays;
  }
  if ((input.from ?? undefined) !== undefined || (input.to ?? undefined) !== undefined) {
    const { from, to } = readPeriod(manifest, input.from ?? 0, input.to ?? manifest.days - 1);
    if (from > 0 || to < manifest.days - 1) Object.assign(filter, { from, to });
  }
  return filter;
}

export function readChart(manifest: Manifest, input: unknown): Chart {
  if (!isRecord(input)) throw new InvalidChart("The chart is not valid");
  const chart: Chart = {
    measure: oneOf(measureNames, input.measure, "measure"),
    by: oneOf(groupingNames, input.by, "by"),
    shape: oneOf(shapeNames, input.shape, "shape"),
    perDay: input.perDay === true,
    filter: readFilter(manifest, input.filter ?? {}),
  };
  if (input.lead !== undefined && input.lead !== null) chart.lead = oneOf(["high", "low", "trend"] as const, input.lead, "lead");
  if (input.plain === true) chart.plain = true;
  if (Array.isArray(input.focus)) {
    const known = splitNames.flatMap((part) => namesOf(manifest, part));
    const focus = input.focus.filter((name) => known.includes(name));
    if (focus.length) chart.focus = focus;
  }
  if (input.split !== undefined && input.split !== null) chart.split = oneOf(splitNames, input.split, "split");
  if (input.periods !== undefined && input.periods !== null) {
    if (!Array.isArray(input.periods) || input.periods.length > 4) throw new InvalidChart("periods must be a list of 2 to 4 date ranges");
    chart.periods = input.periods.map((period) => {
      if (!isRecord(period)) throw new InvalidChart("Each period needs from and to");
      return readPeriod(manifest, period.from, period.to);
    });
  }
  if (input.sides !== undefined && input.sides !== null) {
    if (!Array.isArray(input.sides) || input.sides.length > seriesLimit) throw new InvalidChart(`sides must be a list of 2 to ${seriesLimit} filters`);
    const sides = input.sides.map((side) => readFilter(manifest, side));
    if (new Set(sides.map((side) => JSON.stringify(side))).size !== sides.length) throw new InvalidChart("Each side must be different");
    chart.sides = sides;
  }
  return tidyChart(manifest, chart);
}

type Sums = { revenue: number; orders: number; units: number; days: number };

function weekdayOf(firstDay: string, day: number): number {
  return (new Date(Date.parse(`${firstDay}T00:00:00Z`) + day * 86_400_000).getUTCDay() + 6) % 7;
}

export function countDays(manifest: Manifest, filter: Filter): number {
  const from = filter.from ?? 0;
  const to = filter.to ?? manifest.days - 1;
  if (!filter.weekdays) return to - from + 1;
  return Array.from({ length: to - from + 1 }, (_, i) => weekdayOf(manifest.firstDay, from + i)).filter((day) => filter.weekdays!.includes(day)).length;
}

function collect(manifest: Manifest, summary: Summary, chart: Chart, period: Period, filter: Filter): Map<string, Sums> {
  const groups = new Map<string, Sums>();
  const length = period.to - period.from + 1;
  const open = countDays(manifest, filter);
  const { by } = chart;
  if (by === "hour") {
    for (const { key, ...sums } of summary.hours) groups.set(String(key), { ...sums, days: open });
    return groups;
  }
  if (by !== "weekday" && !calendar.includes(by)) {
    for (const { key, ...sums } of summary[summaryLists[by as Split]]) groups.set(key, { ...sums, days: open });
    return groups;
  }
  const byDay = new Map(summary.days.map((day) => [day.key, day]));
  const start = Date.parse(`${manifest.firstDay}T00:00:00Z`);
  for (let day = period.from; day <= period.to; day++) {
    if (filter.weekdays && !filter.weekdays.includes(weekdayOf(manifest.firstDay, day))) continue;
    const iso = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
    const key = by === "weekday" ? String(weekdayOf(manifest.firstDay, day)) : by === "month" ? iso.slice(0, 7) : by === "week" ? String(Math.min(Math.floor((day - period.from) / 7), Math.max(0, Math.floor(length / 7) - 1))) : comparesDates(chart) ? String(day - period.from) : String(day);
    const sums = groups.get(key) ?? { revenue: 0, orders: 0, units: 0, days: 0 };
    const found = byDay.get(iso);
    if (found) {
      sums.revenue += found.revenue;
      sums.orders += found.orders;
      sums.units += found.units;
    }
    sums.days++;
    groups.set(key, sums);
  }
  return groups;
}

function measureOf(measure: Measure, perDay: boolean, sums: Sums | undefined): number | null {
  if (!sums) return null;
  if (measure === "average") return sums.orders ? sums.revenue / sums.orders : null;
  const value = { sales: sums.revenue, orders: sums.orders, items: sums.units }[measure];
  return perDay ? value / Math.max(1, sums.days) : value;
}

export function calculateChart(manifest: Manifest, summarise: (filter: Filter) => Summary, chart: Chart): ChartData {
  const { filter, split, periods, sides, measure, perDay, by } = chart;
  const reach = (part: Filter): Period => ({ from: part.from ?? 0, to: part.to ?? manifest.days - 1 });
  const whole = reach(filter);
  const parts = sides
    ? sides.map((side) => ({ name: "", period: reach(side), filter: side }))
    : periods
    ? periods.map((period) => ({ name: "", period, filter: { ...filter, ...period } }))
    : split
      ? splitValues(manifest, split, filter).map((name) => ({ name, period: whole, filter: { ...filter, [filterLists[split]]: [name] } }))
      : [{ name: "", period: whole, filter }];
  const found = parts.map((part) => {
    const summary = summarise(part.filter);
    return { ...part, totals: summary.totals, groups: collect(manifest, summary, chart, part.period, part.filter) };
  });
  const keys = [...new Set(found.flatMap(({ groups }) => [...groups.keys()]))];
  const size = (key: string) => Math.max(...found.map(({ groups }) => measureOf(measure, perDay, groups.get(key)) ?? 0));
  if (["day", "week", "weekday", "hour"].includes(by)) keys.sort((a, b) => Number(a) - Number(b));
  else if (by === "month") keys.sort();
  else keys.sort((a, b) => size(b) - size(a) || a.localeCompare(b));
  if (by === "hour" && keys.length) {
    const first = Number(keys[0]);
    const last = Number(keys.at(-1));
    keys.splice(0, keys.length, ...Array.from({ length: last - first + 1 }, (_, i) => String(first + i)));
  }
  return {
    keys,
    series: found.map(({ name, period, filter: used, totals, groups }) => {
      const days = countDays(manifest, used);
      const empty: Sums | undefined = by === "day" || by === "week" || by === "month" ? undefined : { revenue: 0, orders: 0, units: 0, days };
      return {
        name,
        filter: used,
        ...(periods && { period }),
        days,
        total: measureOf(measure, perDay, { revenue: totals.revenue, orders: totals.orders, units: totals.units, days }),
        values: keys.map((key) => measureOf(measure, perDay, groups.get(key) ?? empty)),
      };
    }),
  };
}

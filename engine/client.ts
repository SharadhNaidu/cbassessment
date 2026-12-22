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

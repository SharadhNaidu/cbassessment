import { createHash } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { dataDir, databasePath, openDatabase, type Database } from "./db.ts";

type Order = { bill: number; day: number; second: number; outlet: string; type: string; payment: string };
type Line = { bill: number; item: string; quantity: number };
type MenuItem = { item: string; category: string; price: number };
type PackedOrder = { bill: number; day: number; hour: number; second: number; channel: number; codes: number[] };

const outputDir = path.join(dataDir, "public");
const quantities = 4;

function index(values: string[], value: string): number {
  const position = values.indexOf(value);
  if (position < 0) throw new Error(`Unknown value: ${value}`);
  return position;
}

function byte(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new Error(`Value does not fit in one byte: ${value}`);
  return value;
}

function compareOrders(a: PackedOrder, b: PackedOrder): number {
  const difference = a.day - b.day || a.hour - b.hour || a.channel - b.channel || a.codes.length - b.codes.length;
  if (difference !== 0) return difference;
  for (let i = 0; i < a.codes.length; i++) {
    const step = a.codes[i]! - b.codes[i]!;
    if (step !== 0) return step;
  }
  return a.bill - b.bill;
}

function encode(orders: PackedOrder[], lineCount: number, firstBill: number) {
  const count = orders.length;
  const core = new Uint8Array(count * 4 + lineCount * 2);
  const details = new Uint8Array(count * 5);
  let line = 0;
  let day = 0;
  let hour = 0;
  let channel = 0;

  orders.forEach((order, i) => {
    core[i] = byte(order.day - day);
    core[count + i] = (order.hour - hour) & 255;
    core[count * 2 + i] = (order.channel - channel) & 255;
    core[count * 3 + i] = byte(order.codes.length);
    ({ day, hour, channel } = order);

    let previous = -1;
    for (const code of order.codes) {
      const item = Math.floor(code / quantities);
      core[count * 4 + line] = byte(item - previous - 1);
      core[count * 4 + lineCount + line] = code % quantities;
      previous = item;
      line++;
    }

    const bill = order.bill - firstBill;
    if (bill < 0 || bill >= 2 ** 24) throw new Error(`Bill number out of range: ${order.bill}`);
    details[i] = bill & 255;
    details[count + i] = (bill >> 8) & 255;
    details[count * 2 + i] = bill >> 16;
    details[count * 3 + i] = order.second & 255;
    details[count * 4 + i] = byte(order.second >> 8);
  });

  if (line !== lineCount) throw new Error(`Packed ${line} lines, expected ${lineCount}`);
  return { core, details };
}

function* decode(core: Uint8Array, details: Uint8Array, count: number, lineCount: number, firstBill: number): Generator<PackedOrder> {
  let line = 0;
  let day = 0;
  let hour = 0;
  let channel = 0;
  for (let i = 0; i < count; i++) {
    day += core[i]!;
    hour = (hour + core[count + i]!) & 255;
    channel = (channel + core[count * 2 + i]!) & 255;
    const codes: number[] = [];
    let item = -1;
    for (const end = line + core[count * 3 + i]!; line < end; line++) {
      item += core[count * 4 + line]! + 1;
      codes.push(item * quantities + core[count * 4 + lineCount + line]!);
    }
    const bill = firstBill + (details[i]! | (details[count + i]! << 8) | (details[count * 2 + i]! << 16));
    const second = details[count * 3 + i]! | (details[count * 4 + i]! << 8);
    yield { bill, day, hour, second, channel, codes };
  }
}

async function summarise(db: Database) {
  const lines = `from order_items join orders using (bill_no) join menu_items using (item)`;
  const revenue = `sum(quantity * price)`;
  const perOrder = (key: string) =>
    db.query(`select ${key} as key, ${revenue} as revenue, count(distinct bill_no) as orders, sum(quantity) as units ${lines} group by 1 order by 1`);
  const [totals] = await db.query(`select count(*) as "records", count(distinct bill_no) as orders, ${revenue} as revenue, sum(quantity) as units ${lines}`);
  return {
    totals,
    days: await perOrder("strftime(ordered_at, '%Y-%m-%d')"),
    hours: await perOrder("hour(ordered_at)"),
    outlets: await perOrder("outlet"),
    orderTypes: await perOrder("order_type"),
    payments: await perOrder("payment"),
    categories: await perOrder("category"),
    items: await perOrder("item"),
  };
}

async function publish(name: string, extension: string, content: Uint8Array): Promise<{ file: string; bytes: number; compressedBytes: number }> {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12);
  const file = `${name}.${hash}.${extension}`;
  const compressed = brotliCompressSync(content, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
      [constants.BROTLI_PARAM_SIZE_HINT]: content.length,
    },
  });
  await writeFile(path.join(outputDir, file), content);
  await writeFile(path.join(outputDir, `${file}.br`), compressed);
  return { file, bytes: content.length, compressedBytes: compressed.length };
}

async function main(): Promise<void> {
  const db = await openDatabase(databasePath, { readOnly: true });
  try {
    const menu = await db.query<MenuItem>("select item, category, price from menu_items order by item");
    const [start] = await db.query<{ first_day: string; days: number; first_bill: number }>(`
      select strftime(min(ordered_at), '%Y-%m-%d') as first_day, date_diff('day', min(ordered_at)::date, max(ordered_at)::date) + 1 as days, min(bill_no) as first_bill from orders
    `);
    if (!start) throw new Error("The database has no orders");
    const rows = await db.query<Order>(`
      select bill_no as bill, date_diff('day', date '${start.first_day}', ordered_at::date) as day, (epoch(ordered_at)::bigint % 86400) as second, outlet, order_type as type, payment from orders order by bill_no
    `);
    const lines = await db.query<Line>("select bill_no as bill, item, quantity from order_items");

    const unique = (values: string[]) => [...new Set(values)].sort();
    const outlets = unique(rows.map((row) => row.outlet));
    const orderTypes = unique(rows.map((row) => row.type));
    const payments = unique(rows.map((row) => row.payment));
    const itemIndex = new Map(menu.map((entry, i) => [entry.item, i]));
    byte(outlets.length * orderTypes.length * payments.length - 1);
    byte(menu.length * quantities - 1);

    const byBill = new Map<number, PackedOrder>();
    for (const row of rows) {
      const channel = (index(outlets, row.outlet) * orderTypes.length + index(orderTypes, row.type)) * payments.length + index(payments, row.payment);
      byBill.set(row.bill, { bill: row.bill, day: row.day, hour: Math.floor(row.second / 3600), second: row.second % 3600, channel, codes: [] });
    }
    for (const line of lines) {
      const item = itemIndex.get(line.item);
      const order = byBill.get(line.bill);
      if (item === undefined || !order) throw new Error(`Line does not match the menu or orders: ${line.bill} ${line.item}`);
      if (line.quantity < 1 || line.quantity > quantities) throw new Error(`Quantity out of range: ${line.quantity}`);
      order.codes.push(item * quantities + line.quantity - 1);
    }
    const orders = [...byBill.values()];
    for (const order of orders) order.codes.sort((a, b) => a - b);
    orders.sort(compareOrders);

    const { core, details } = encode(orders, lines.length, start.first_bill);
    let checked = 0;
    for (const actual of decode(core, details, orders.length, lines.length, start.first_bill)) {
      const wanted = byBill.get(actual.bill);
      if (JSON.stringify(actual) !== JSON.stringify(wanted)) throw new Error(`Packed order does not match the database: ${actual.bill}`);
      byBill.delete(actual.bill);
      checked++;
    }
    if (byBill.size !== 0) throw new Error(`${byBill.size} orders are missing from the packed files`);

    await mkdir(outputDir, { recursive: true });
    const manifest = {
      firstDay: start.first_day,
      days: start.days,
      firstBill: start.first_bill,
      orders: orders.length,
      lines: lines.length,
      quantities,
      outlets,
      orderTypes,
      payments,
      menu,
      core: await publish("core", "bin", core),
      details: await publish("details", "bin", details),
      summary: await publish("summary", "json", Buffer.from(JSON.stringify(await summarise(db)))),
    };
    const manifestPath = path.join(outputDir, "manifest.json");
    await writeFile(`${manifestPath}.new`, JSON.stringify(manifest));
    await rename(`${manifestPath}.new`, manifestPath);

    const current = new Set(["manifest.json", ...[manifest.core, manifest.details, manifest.summary].flatMap(({ file }) => [file, `${file}.br`])]);
    for (const file of await readdir(outputDir)) if (!current.has(file)) await rm(path.join(outputDir, file));

    console.log(`Packed and verified ${checked} orders`);
    for (const { file, bytes, compressedBytes } of [manifest.core, manifest.details, manifest.summary]) {
      console.log(`${file}: ${Math.round(bytes / 1024)} KB, ${Math.round(compressedBytes / 1024)} KB compressed`);
    }
  } finally {
    db.close();
  }
}

main().catch((error: unknown) => {
  console.error(`Packing stopped: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

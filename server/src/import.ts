import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { dataDir, databasePath, openDatabase, type Database } from "./db.ts";

const expected = {
  fileHash: "a3348fae0e3ba4c5a73cdad449f7790f2bff08e69f7414aca7e1ca751b5c3a64",
  columns: ["BillNo", "Outlet_Name", "Order_Datetime", "Group", "Order_Type", "Item", "Price", "Quantity", "Settlement", "Brand"],
  outlets: ["HSR Layout", "Indiranagar", "JP Nagar", "Koramangala", "MG Road", "Whitefield"],
  orderTypes: ["Delivery", "Dine-In", "Takeaway"],
  payments: ["Cash/Card/Coupon", "Dineout", "SwiggyPay", "ZomatoPay"],
  categories: ["Burgers", "Combos", "Desserts", "Drinks", "Extras", "Sides", "Wraps"],
  brands: ["Burger Town"],
  menuItems: 45,
  firstDay: "2025-06-17",
  lastDay: "2026-06-16",
  rows: 300_000,
  orders: 110_478,
  units: 434_448,
  revenue: 69_480_952,
};

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const list = (values: string[]) => values.map(quote).join(", ");

const rules: Record<string, string> = {
  "empty cells": `select count(*) as bad from raw where ${expected.columns.map((name) => `"${name}" is null`).join(" or ")}`,
  "prices or quantities that are not valid whole numbers": `select count(*) as bad from raw where Price < 0 or Quantity < 1 or Price <> floor(Price) or Quantity <> floor(Quantity) or BillNo <> floor(BillNo)`,
  "repeated items within a bill": `select count(*) as bad from (select 1 from raw group by BillNo, Item having count(*) > 1)`,
  "bills with conflicting details": `select count(*) as bad from (select 1 from raw group by BillNo having count(distinct Outlet_Name) > 1 or count(distinct Order_Datetime) > 1 or count(distinct Order_Type) > 1 or count(distinct Settlement) > 1)`,
  "items with conflicting prices or categories": `select count(*) as bad from (select 1 from raw group by Item having count(distinct Price) > 1 or count(distinct "Group") > 1)`,
  "unknown outlets": `select count(*) as bad from raw where Outlet_Name not in (${list(expected.outlets)})`,
  "unknown order types": `select count(*) as bad from raw where Order_Type not in (${list(expected.orderTypes)})`,
  "unknown payment methods": `select count(*) as bad from raw where Settlement not in (${list(expected.payments)})`,
  "unknown categories": `select count(*) as bad from raw where "Group" not in (${list(expected.categories)})`,
  "unknown brands": `select count(*) as bad from raw where Brand not in (${list(expected.brands)})`,
  "dates outside the expected year": `select count(*) as bad from raw where Order_Datetime::date not between ${quote(expected.firstDay)} and ${quote(expected.lastDay)}`,
};

async function checkRaw(db: Database): Promise<void> {
  const columns = (await db.query<{ column_name: string }>("select column_name from (describe raw)")).map((row) => row.column_name);
  if (columns.join() !== expected.columns.join()) throw new Error(`Unexpected columns: ${columns.join(", ")}`);

  const problems: string[] = [];
  for (const [name, sql] of Object.entries(rules)) {
    const [result] = await db.query<{ bad: number }>(sql);
    if (result?.bad !== 0) problems.push(`${name}: ${result?.bad}`);
  }
  if (problems.length > 0) throw new Error(`The data failed these checks:\n  ${problems.join("\n  ")}`);
}

async function checkTotals(db: Database): Promise<void> {
  const [actual] = await db.query<{ rows: number; orders: number; units: number; revenue: number; menuItems: number }>(`
    select
      count(*) as "rows",
      (select count(*) from orders) as orders,
      sum(quantity) as units,
      sum(quantity * price) as revenue,
      (select count(*) from menu_items) as "menuItems"
    from order_items join orders using (bill_no) join menu_items using (item)
  `);
  for (const key of ["rows", "orders", "units", "revenue", "menuItems"] as const) {
    if (actual?.[key] !== expected[key]) throw new Error(`Total for ${key} is ${actual?.[key]}, expected ${expected[key]}`);
  }

  const rebuilt = `
    select o.bill_no::double as BillNo, o.outlet, o.ordered_at, m.category, o.order_type, i.item, m.price::double as price, i.quantity::double as quantity, o.payment
    from order_items i join orders o using (bill_no) join menu_items m using (item)
  `;
  const original = `select BillNo, Outlet_Name, Order_Datetime::timestamp, "Group", Order_Type, Item, Price::double, Quantity::double, Settlement from raw`;
  const [difference] = await db.query<{ bad: number }>(`
    select (select count(*) from (${original} except all ${rebuilt})) + (select count(*) from (${rebuilt} except all ${original})) as bad
  `);
  if (difference?.bad !== 0) throw new Error(`${difference?.bad} stored rows differ from the Excel file`);
}

async function main(): Promise<void> {
  const source = path.resolve(process.argv[2] ?? path.join(dataDir, "data.xlsx"));
  if (!existsSync(source)) throw new Error(`Excel file not found: ${source}`);

  const started = performance.now();
  const building = `${databasePath}.building`;
  const cleanUp = () => Promise.all([rm(building, { force: true }), rm(`${building}.wal`, { force: true })]);
  await mkdir(dataDir, { recursive: true });
  await cleanUp();

  let db: Database | undefined;
  try {
    db = await openDatabase(building);
    await db.run("install excel; load excel");
    await db.run(`create temp table raw as select * from read_xlsx(${quote(source)}, header = true)`);
    await checkRaw(db);
    await db.run(await readFile(path.join(import.meta.dirname, "../db/schema.sql"), "utf8"));
    await db.run(`insert into menu_items select distinct Item, "Group", Price::integer from raw order by Item`);
    await db.run(`insert into orders select distinct BillNo::integer, Outlet_Name, Order_Datetime::timestamp, Order_Type, Settlement from raw order by 1`);
    await db.run(`insert into order_items select BillNo::integer, Item, Quantity::integer from raw order by 1, 2`);
    await checkTotals(db);
    const fileHash = createHash("sha256").update(await readFile(source)).digest("hex");
    if (fileHash !== expected.fileHash) throw new Error("The Excel file is not the original dataset: its fingerprint is different");
    await db.run("checkpoint");
    db.close();
    db = undefined;
    await rename(building, databasePath);
  } catch (error) {
    db?.close();
    await cleanUp();
    throw error;
  }

  console.log(`Imported ${expected.rows} rows and ${expected.orders} orders in ${Math.round(performance.now() - started)} ms`);
}

main().catch((error: unknown) => {
  console.error(`Import stopped. The existing database was not changed.\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

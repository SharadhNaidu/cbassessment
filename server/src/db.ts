import path from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";

export const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(import.meta.dirname, "../data"));
export const databasePath = path.join(dataDir, "sales.duckdb");

export type Row = Record<string, string | number | null>;

function plain(value: unknown): string | number | null {
  if (value === null || typeof value === "string" || typeof value === "number") return value;
  if (typeof value === "bigint") {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new Error(`Number too large to read safely: ${value}`);
    return number;
  }
  throw new Error(`Unsupported value from the database: ${String(value)}`);
}

export async function openDatabase(file: string, options: { readOnly?: boolean } = {}) {
  const instance = await DuckDBInstance.create(file, {
    access_mode: options.readOnly ? "READ_ONLY" : "READ_WRITE",
    memory_limit: "800MB",
  });
  const connection = await instance.connect();

  return {
    async run(sql: string): Promise<void> {
      await connection.run(sql);
    },
    async query<T extends Row>(sql: string): Promise<T[]> {
      const reader = await connection.runAndReadAll(sql);
      return reader
        .getRowObjects()
        .map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)])) as T);
    },
    close(): void {
      connection.closeSync();
      instance.closeSync();
    },
  };
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;

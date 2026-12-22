import type { Filter, Summary } from "../../engine/client.ts";
import { toDate, toIso } from "./format.ts";

export type Trend = { kind: "short" | "steady" | "unclear" | "up" | "down"; change: number };
export type Drivers = { days: number; salesPerDay: number; ordersPerDay: number; averageBill: number; trend: Trend };

export const dailyLimit = 100;
const trendMinimum = 28;
const certainty = 1.96;
const steadyLimit = 0.05;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => sum(values) / values.length;
const spread = (values: number[]) => {
  const middle = mean(values);
  return sum(values.map((value) => (value - middle) ** 2)) / (values.length - 1);
};

function readTrend(daily: number[]): Trend {
  if (daily.length < trendMinimum) return { kind: "short", change: 0 };
  const half = Math.floor(daily.length / 2);
  const before = daily.slice(0, half);
  const after = daily.slice(-half);
  if (mean(before) === 0) return { kind: "unclear", change: 0 };
  const change = mean(after) / mean(before) - 1;
  const doubt = Math.sqrt(spread(before) / half + spread(after) / half);
  if (Math.abs(mean(after) - mean(before)) > certainty * doubt) return { kind: change > 0 ? "up" : "down", change };
  return { kind: Math.abs(change) < steadyLimit ? "steady" : "unclear", change };
}

export function readDrivers(summary: Summary, filter: Filter, firstDay: string, totalDays: number): Drivers {
  const from = filter.from ?? 0;
  const to = filter.to ?? totalDays - 1;
  const revenue = new Map(summary.days.map((day) => [day.key, day.revenue]));
  const open = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((day) => !filter.weekdays || filter.weekdays.includes((toDate(firstDay, day).getUTCDay() + 6) % 7));
  const daily = open.map((day) => revenue.get(toIso(firstDay, day)) ?? 0);
  const { totals } = summary;
  return {
    days: daily.length,
    salesPerDay: totals.revenue / Math.max(1, daily.length),
    ordersPerDay: totals.orders / Math.max(1, daily.length),
    averageBill: totals.orders ? totals.revenue / totals.orders : 0,
    trend: readTrend(daily),
  };
}

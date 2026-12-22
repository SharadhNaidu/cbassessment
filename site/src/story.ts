import { comparesDates, shapesFor, splitValues, tidyChart, type Chart, type ChartData, type Filter, type Manifest, type Measure, type Summary } from "../../engine/client.ts";
import { readDrivers, type Drivers } from "./drivers.ts";
import { aboutRupees, count, dateRange, hourName, hourRange, hourSpan, listNames, longDate, monthName, percent, rate, rupees, shortRupees, toDate, toIso, weekdays } from "./format.ts";

export type Fact = { id: string; value: string; sentence: string };

const paymentNames: Record<string, string> = { "Cash/Card/Coupon": "Cash, card or coupon", SwiggyPay: "Swiggy", ZomatoPay: "Zomato" };
export const nameOf = (key: string) => paymentNames[key] ?? key;

const alike = 0.03;
const enough = 100;
const windowHours = 3;

export function tellTrend({ trend, salesPerDay, days }: Drivers): string {
  const pace = aboutRupees(salesPerDay);
  if (days === 1) return "This is a single day, so there is no trend to show.";
  if (trend.kind === "steady") return `Neither. Sales have stayed at about ${pace} a day.`;
  if (trend.kind === "short") return `Sales averaged about ${pace} a day. Choose four weeks or more to see a trend.`;
  if (trend.kind === "unclear") return `It is hard to say. Sales averaged about ${pace} a day, but jump around too much to show a clear rise or fall.`;
  return `${trend.kind === "up" ? "Up" : "Down"}. Sales in the second half of this period were ${percent(Math.abs(trend.change))} ${trend.kind === "up" ? "higher" : "lower"} than in the first.`;
}

export function describeFood(manifest: Manifest, filter: Filter): string | undefined {
  if (filter.items) return filter.items.length <= 3 ? listNames(filter.items) : `${filter.items[0]} and ${filter.items.length - 1} more`;
  if (filter.categories) return listNames(filter.categories.map((name, i) => (i ? name.toLowerCase() : name)));
  return undefined;
}

export function describeHours(hours: number[]): string {
  const together = hours.every((hour, i) => i === 0 || hour === hours[i - 1]! + 1);
  return together ? hourRange(hours[0]!, hours.at(-1)! + 1) : `${hours.length} chosen hours`;
}

export function describeWeekdays(days: number[]): string {
  if (days.join() === "5,6") return "weekends";
  if (days.join() === "0,1,2,3,4") return "weekdays";
  return listNames(days.map((day) => `${weekdays[day]}s`));
}

export function describeSelection(manifest: Manifest, filter: Filter, withDates = false): string {
  const parts = [describeFood(manifest, filter) ?? "Everything sold"];
  if (filter.outlets) parts.push(`at ${filter.outlets.length <= 3 ? listNames(filter.outlets) : `${filter.outlets.length} outlets`}`);
  if (filter.orderTypes) parts.push(`for ${listNames(filter.orderTypes.map((name) => name.toLowerCase()))}`);
  if (filter.payments) parts.push(`paid by ${listNames(filter.payments.map((name) => (name === "Cash/Card/Coupon" ? "cash, card or coupon" : nameOf(name))))}`);
  if (filter.hours) parts.push(`from ${describeHours(filter.hours)}`);
  if (filter.weekdays) parts.push(`on ${describeWeekdays(filter.weekdays)}`);
  if (withDates && filter.from !== undefined) return `${parts.join(" ")}, ${namePeriod(manifest, filter.from, filter.to!)}`;
  return parts.join(" ");
}

export function busiestWindow(hours: Summary["hours"]): { from: number; share: number } | undefined {
  const total = hours.reduce((sum, hour) => sum + hour.orders, 0);
  if (!total) return undefined;
  const orders = new Map(hours.map((hour) => [hour.key, hour.orders]));
  const starts = Array.from({ length: 24 - windowHours + 1 }, (_, i) => i);
  const sizes = starts.map((from) => Array.from({ length: windowHours }, (_, i) => orders.get(from + i) ?? 0).reduce((a, b) => a + b, 0));
  const best = sizes.indexOf(Math.max(...sizes));
  return { from: best, share: sizes[best]! / total };
}

export function itemsForHalf(items: Summary["items"], revenue: number): number {
  let running = 0;
  let needed = 0;
  for (const item of [...items].sort((a, b) => b.revenue - a.revenue)) {
    if (running >= revenue / 2) break;
    running += item.revenue;
    needed++;
  }
  return needed;
}

const best = <T extends { revenue: number }>(groups: T[]) => [...groups].sort((a, b) => b.revenue - a.revenue);

export type Context = { everything: Summary; allOutlets: Summary };

export function readContext(summarise: (filter: Filter) => Summary, filter: Filter): Context {
  const { outlets: _outlets, ...anywhere } = filter;
  return { everything: summarise(filter.from === undefined ? {} : { from: filter.from, to: filter.to }), allOutlets: summarise(anywhere) };
}

export function readFacts(manifest: Manifest, summary: Summary, filter: Filter, { everything, allOutlets }: Context): Fact[] {
  const { totals } = summary;
  const facts: Fact[] = [];
  if (!totals.orders) return facts;
  const add = (id: string, value: string, sentence: string) => facts.push({ id, value, sentence });
  const drivers = readDrivers(summary, filter, manifest.firstDay, manifest.days);
  const wholeOrder = !filter.items && !filter.categories;
  const narrowed = totals.revenue < everything.totals.revenue;
  const plenty = totals.orders >= enough;
  const against = (here: number, there: number) => (!narrowed ? "" : Math.abs(here - there) < 0.015 ? " That is the same as the whole business." : ` Across the whole business it is ${percent(there)}.`);
  const dayName = (key: string) => longDate(new Date(`${key}T00:00:00Z`));

  if (narrowed && totals.revenue / everything.totals.revenue >= 0.005) {
    const share = percent(totals.revenue / everything.totals.revenue);
    add("share", share, `of all sales in this period come from this selection: ${shortRupees(totals.revenue)} of ${shortRupees(everything.totals.revenue)}.`);
  }

  const everyOutlet = best(allOutlets.outlets);
  if (filter.outlets?.length === 1 && everyOutlet.length > 2) {
    const place = everyOutlet.findIndex((outlet) => outlet.key === filter.outlets![0]) + 1;
    const ahead = everyOutlet[place - 2];
    const behind = everyOutlet[place];
    if (place) add("rank", `${place} of ${everyOutlet.length}`, `is where ${filter.outlets[0]} ranks among the outlets${ahead ? `, behind ${ahead.key} (${shortRupees(ahead.revenue)})` : behind ? `, ahead of ${behind.key} (${shortRupees(behind.revenue)})` : ""}.`);
  }
  const outlets = best(summary.outlets);
  if (outlets.length > 1) {
    const top = outlets[0]!;
    const last = outlets.at(-1)!;
    add("top_outlet", top.key, `sells the most of the ${outlets.length} outlets: ${shortRupees(top.revenue)}, or ${percent(top.revenue / totals.revenue)}.`);
    add("last_outlet", last.key, `sells the least of the ${outlets.length} outlets: ${shortRupees(last.revenue)}, or ${percent(last.revenue / totals.revenue)}.`);
  }

  if (plenty && !filter.hours) {
    const busy = busiestWindow(summary.hours)!;
    const usual = busiestWindow(everything.hours)!;
    add("busy_hours", hourRange(busy.from, busy.from + windowHours), `is the busiest stretch, with ${percent(busy.share)} of orders.${!narrowed ? "" : usual.from === busy.from ? " That is the same rush as the whole business." : ` For the whole business it is ${hourRange(usual.from, usual.from + windowHours)}.`}`);
    const quiet = [...summary.hours].sort((a, b) => a.orders - b.orders)[0]!;
    if (summary.hours.length > 6) add("quiet_hour", hourRange(quiet.key, quiet.key + 1), `is the quietest hour, with ${percent(quiet.orders / totals.orders)} of orders.`);
  }

  if (summary.days.length >= 7) {
    const days = best(summary.days);
    const usual = aboutRupees(drivers.salesPerDay);
    add("best_day", dayName(days[0]!.key), `was the best day, with ${rupees(days[0]!.revenue)}. A usual day is about ${usual}.`);
    if (summary.days.length === drivers.days) add("worst_day", dayName(days.at(-1)!.key), `was the slowest day, with ${rupees(days.at(-1)!.revenue)}. A usual day is about ${usual}.`);
  }
  if (drivers.days >= 85 && !filter.weekdays) {
    const months = new Map<string, { revenue: number; days: number }>();
    for (let day = filter.from ?? 0; day <= (filter.to ?? manifest.days - 1); day++) {
      const key = toIso(manifest.firstDay, day).slice(0, 7);
      const month = months.get(key) ?? { revenue: 0, days: 0 };
      month.days++;
      months.set(key, month);
    }
    for (const day of summary.days) months.get(day.key.slice(0, 7))!.revenue += day.revenue;
    const ranked = [...months].filter(([, month]) => month.days >= 28).sort(([, a], [, b]) => b.revenue / b.days - a.revenue / a.days);
    if (ranked.length > 2) {
      const [key, month] = ranked[0]!;
      const date = new Date(`${key}-01T00:00:00Z`);
      add("best_month", `${monthName(date)} ${date.getUTCFullYear()}`, `was the strongest full month, at about ${aboutRupees(month.revenue / month.days)} a day.`);
    }
  }

  const items = best(summary.items);
  if (items.length > 1) {
    add("top_item", items[0]!.key, `earns the most of the ${items.length} items sold: ${shortRupees(items[0]!.revenue)}.`);
    const popular = [...items].sort((a, b) => b.units - a.units)[0]!;
    if (popular.key !== items[0]!.key) add("popular_item", popular.key, `is ordered the most: ${count(popular.units)} sold.`);
  }
  if (items.length > 5) add("half", `${itemsForHalf(items, totals.revenue)} items`, `out of ${items.length} bring in half of all the money here.`);
  const categories = best(summary.categories);
  if (categories.length > 1) add("top_category", categories[0]!.key, `bring in the most money of any part of the menu: ${percent(categories[0]!.revenue / totals.revenue)}.`);

  if (wholeOrder && plenty) {
    for (const [id, name, words] of [["drinks", "Drinks", "a drink"], ["desserts", "Desserts", "a dessert"], ["sides", "Sides", "a side"], ["combos", "Combos", "a combo"]] as const) {
      const here = (summary.categories.find((category) => category.key === name)?.orders ?? 0) / totals.orders;
      const there = (everything.categories.find((category) => category.key === name)?.orders ?? 0) / everything.totals.orders;
      add(id, percent(here), `of orders include ${words}.${against(here, there)}`);
    }
  }
  if (plenty && summary.orderTypes.length > 1) {
    const top = [...summary.orderTypes].sort((a, b) => b.orders - a.orders)[0]!;
    const there = (everything.orderTypes.find((type) => type.key === top.key)?.orders ?? 0) / everything.totals.orders;
    add("order_type", percent(top.orders / totals.orders), `of orders are ${top.key.toLowerCase()}, more than any other way of ordering.${against(top.orders / totals.orders, there)}`);
  }
  const { trend } = drivers;
  if (trend.kind === "up" || trend.kind === "down") add("trend", `${percent(Math.abs(trend.change))} ${trend.kind === "up" ? "higher" : "lower"}`, "is how sales in the second half of this period compare with the first.");
  if (trend.kind === "steady") add("trend", "Steady", `Sales have stayed at about ${aboutRupees(drivers.salesPerDay)} a day.`);
  if (wholeOrder) {
    const usual = everything.totals.revenue / everything.totals.orders;
    add("bill", rupees(drivers.averageBill), `is the average bill.${narrowed ? ` Across the whole business it is ${rupees(usual)}.` : ""}`);
  }
  return facts;
}

export const factLimit = 6;
const usualOrder = ["share", "rank", "top_outlet", "busy_hours", "top_item", "best_day", "trend", "half", "drinks", "bill", "order_type"];

export function pickFacts(facts: Fact[], ids: string[] = usualOrder): Fact[] {
  return [...new Set([...ids, ...usualOrder])].flatMap((id) => facts.find((fact) => fact.id === id) ?? []).slice(0, factLimit);
}

export const measureLabels: Record<Measure, string> = { sales: "Sales", orders: "Orders", items: "Items sold", average: "Average bill" };
export const groupLabels: Record<Chart["by"], string> = { day: "Day", week: "Week", month: "Month", weekday: "Day of the week", hour: "Time of day", outlet: "Outlet", category: "Menu category", item: "Menu item", orderType: "Order type", payment: "Payment" };

export const isMoney = (measure: Measure) => measure === "sales" || measure === "average";
export const showExact = (measure: Measure, value: number | null) => (value === null ? "No data" : isMoney(measure) ? rupees(value) : value % 1 ? rate(value) : count(value));
export function showShort(measure: Measure, value: number): string {
  if (value >= 10) return isMoney(measure) ? shortRupees(value) : shortRupees(value).slice(1);
  return `${isMoney(measure) ? "₹" : ""}${Number(value.toPrecision(3))}`;
}

export function nameGroup(manifest: Manifest, chart: Chart, key: string): string {
  const { by, filter } = chart;
  if (by === "hour") return hourName(Number(key));
  if (by === "weekday") return weekdays[Number(key)]!;
  if (by === "month") {
    const date = new Date(`${key}-01T00:00:00Z`);
    return `${monthName(date)} ${date.getUTCFullYear()}`;
  }
  if (by === "day") return comparesDates(chart) ? `Day ${Number(key) + 1}` : longDate(toDate(manifest.firstDay, Number(key)));
  if (by === "week") return `Week of ${longDate(toDate(manifest.firstDay, (filter.from ?? 0) + Number(key) * 7))}`;
  return nameOf(key);
}

export function namePeriod(manifest: Manifest, from: number, to: number): string {
  const first = toDate(manifest.firstDay, from);
  const last = toDate(manifest.firstDay, to);
  const wholeMonth = first.getUTCDate() === 1 && first.getUTCMonth() === last.getUTCMonth() && toDate(manifest.firstDay, to + 1).getUTCDate() === 1 && to - from < 31;
  return wholeMonth ? `${monthName(first)} ${first.getUTCFullYear()}` : dateRange(first, last);
}

const lower = (name: string) => (["Swiggy", "Zomato", "Dineout"].includes(name) ? name : name.toLowerCase());
const plural = (value: number, word: string) => (value === 1 ? word.replace(/s$/, "") : word);

function foodWords(manifest: Manifest, filter: Filter): string | undefined {
  if (filter.items) return describeFood(manifest, filter);
  if (filter.categories) return listNames(filter.categories.map(lower));
  return undefined;
}

export function tellDates(manifest: Manifest, filter: Filter): string {
  if (filter.from === undefined) return "over the whole year";
  if (filter.from === filter.to) return `on ${longDate(toDate(manifest.firstDay, filter.from))}`;
  const name = namePeriod(manifest, filter.from, filter.to!);
  return / to /.test(name) ? `from ${name}` : `in ${name}`;
}

function tellPlace(manifest: Manifest, filter: Filter, skip: Set<string>): string {
  const parts: string[] = [];
  if (filter.outlets && !skip.has("outlets")) parts.push(`at ${filter.outlets.length <= 3 ? listNames(filter.outlets) : `${filter.outlets.length} outlets`}`);
  if (filter.orderTypes && !skip.has("orderTypes")) parts.push(`for ${listNames(filter.orderTypes.map(lower))}`);
  if (filter.payments && !skip.has("payments")) parts.push(`paid by ${listNames(filter.payments.map((name) => lower(nameOf(name))))}`);
  if (filter.hours && !skip.has("hours")) parts.push(`between ${describeHours(filter.hours).replace(" to ", " and ")}`);
  if (filter.weekdays && !skip.has("weekdays")) parts.push(`on ${describeWeekdays(filter.weekdays)}`);
  if (!skip.has("dates")) parts.push(tellDates(manifest, filter));
  return parts.join(" ");
}

const parts = ["outlets", "food", "orderTypes", "payments", "hours", "weekdays", "dates"] as const;
type Part = (typeof parts)[number];
const partOf = (filter: Filter, part: Part) => JSON.stringify(part === "food" ? [filter.items, filter.categories] : part === "dates" ? [filter.from, filter.to] : filter[part]);

function differences(sides: Filter[]): Set<Part> {
  return new Set(parts.filter((part) => sides.some((side) => partOf(side, part) !== partOf(sides[0]!, part))));
}

function nameSide(manifest: Manifest, side: Filter, differing: Set<Part>): string {
  const names: string[] = [];
  if (differing.has("outlets")) names.push(side.outlets ? listNames(side.outlets) : "All outlets");
  if (differing.has("food")) names.push(describeFood(manifest, side) ?? "Everything");
  if (differing.has("orderTypes")) names.push(side.orderTypes ? listNames(side.orderTypes) : "All order types");
  if (differing.has("payments")) names.push(side.payments ? listNames(side.payments.map(nameOf)) : "All payments");
  if (differing.has("hours")) names.push(side.hours ? describeHours(side.hours) : "All day");
  if (differing.has("weekdays")) names.push(side.weekdays ? describeWeekdays(side.weekdays).replace(/^w/, "W") : "All days");
  if (differing.has("dates")) names.push(namePeriod(manifest, side.from ?? 0, side.to ?? manifest.days - 1));
  return names.join(", ");
}

export function nameAllSeries(manifest: Manifest, chart: Chart, data: ChartData): string[] {
  if (chart.sides) {
    const differing = differences(chart.sides);
    return chart.sides.map((side) => nameSide(manifest, side, differing));
  }
  return data.series.map((series) => (series.period ? namePeriod(manifest, series.period.from, series.period.to) : nameOf(series.name)));
}

export function titleChart(manifest: Manifest, chart: Chart): string {
  const what = `${measureLabels[chart.measure]}${chart.perDay ? " a day" : ""}`;
  const by = chart.shape === "number" ? "" : ` by ${groupLabels[chart.by].toLowerCase()}`;
  const names = chart.sides ? chart.sides.map((side) => nameSide(manifest, side, differences(chart.sides!))) : chart.periods ? chart.periods.map(({ from, to }) => namePeriod(manifest, from, to)) : chart.split ? splitValues(manifest, chart.split, chart.filter).map(nameOf) : [];
  if (!names.length) return `${what}${by}`;
  return `${what}${by}: ${names.length <= 3 ? listNames(names) : chart.split ? `each ${groupLabels[chart.split].toLowerCase()}` : `${names.length} compared`}`;
}

export function describeChart(manifest: Manifest, chart: Chart): string {
  if (!chart.sides) return describeSelection(manifest, chart.filter, true);
  const shared: Filter = { ...chart.sides[0]! };
  for (const part of differences(chart.sides)) for (const key of part === "food" ? (["items", "categories"] as const) : part === "dates" ? (["from", "to"] as const) : ([part] as const)) delete shared[key];
  return describeSelection(manifest, shared, true);
}

function amount(manifest: Manifest, chart: Chart, filter: Filter, value: number | null): string {
  const { measure, perDay } = chart;
  if (value === null) return "no orders";
  const each = perDay ? " a day" : "";
  const shown = `${perDay && value % 1 ? "about " : ""}${showExact(measure, value)}`;
  if (measure === "sales") return `${shown}${each}`;
  if (measure === "average") return `${shown} a bill`;
  const word = measure === "orders" ? "orders" : filter.categories?.length === 1 ? filter.categories[0]!.toLowerCase() : filter.items?.length === 1 ? filter.items[0]! : "items";
  return `${value === 0 ? "no" : shown} ${plural(value, word)}${each}`;
}

function tellOne(manifest: Manifest, chart: Chart, value: number | null): string {
  const { measure, perDay, filter } = chart;
  const food = foodWords(manifest, filter);
  const where = tellPlace(manifest, filter, new Set());
  const each = perDay ? " a day" : "";
  if (value === null || (value === 0 && measure !== "items")) return `There were no orders${food ? ` for ${food}` : ""} ${where}.`;
  const shown = `${perDay && value % 1 ? "About " : ""}${showExact(measure, value)}`;
  if (measure === "sales") return `${shown}${each}${food ? ` came from ${food}` : " in sales"} ${where}.`;
  if (measure === "average") return food ? `Orders with ${food} spent ${shown} on ${food} on average, ${where}.` : `The average bill was ${shown} ${where}.`;
  if (measure === "orders") return `${shown} ${plural(value, "orders")}${each}${food ? ` included ${food}` : ` ${value === 1 ? "was" : "were"} placed`} ${where}.`;
  if ((filter.items?.length ?? 0) > 1) return `${shown} ${plural(value, "items")}${each} ${value === 1 ? "was" : "were"} sold ${where}, counting ${food}.`;
  const one = filter.items?.length === 1 ? filter.items[0]! : undefined;
  const single = one && value !== 1 && /[a-rt-z]$/.test(one) ? `${one}s` : one;
  const things = single ?? plural(value, food ?? "items");
  return value === 0 ? `No ${things} was sold ${where}.`.replace(/(\w)s was/, "$1s were") : `${shown} ${things}${each} ${value === 1 ? "was sold" : "were sold"} ${where}.`;
}

const isPlural = (name: string) => /^(Weekends|Weekdays|Burgers|Combos|Drinks|Sides|Wraps|Desserts|Extras|All |.*(?: and |, ).*|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days)/.test(name);

function verdict(first: { name: string; value: number }, second: { name: string; value: number }, difference: string): string {
  const [high, low] = first.value >= second.value ? [first, second] : [second, first];
  const is = isPlural(high.name) ? "are" : "is";
  if (high.value === low.value) return "They are exactly the same.";
  if (!low.value) return `${high.name} ${is} higher.`;
  const change = high.value / low.value - 1;
  if (change < 0.02) return `Almost the same: ${high.name} ${is} ahead by just ${difference}.`;
  return change >= 1 ? `${high.name} ${is} ${Number((high.value / low.value).toFixed(1))} times as high.` : `${high.name} ${is} higher by ${difference}, which is ${percent(change)} more.`;
}

export function answerChart(manifest: Manifest, chart: Chart, data: ChartData): string {
  const { measure, perDay } = chart;
  const names = nameAllSeries(manifest, chart, data);
  const series = data.series.map((entry, i) => ({ ...entry, label: names[i]! }));
  if (series.every((entry) => entry.total === null)) return `There were no orders ${series.length === 1 ? `${foodWords(manifest, chart.filter) ? `for ${foodWords(manifest, chart.filter)} ` : ""}${tellPlace(manifest, chart.filter, new Set())}` : "for any of these"}.`;

  if (series.length > 1) {
    const lengths = new Set(series.map((entry) => entry.days));
    const uneven = comparesDates(chart) && lengths.size > 1 && measure !== "average" && !perDay;
    const listed = series.map((entry) => `${entry.label}: ${measure === "items" && entry.total !== null ? `${showExact(measure, entry.total)} sold${perDay ? " a day" : ""}` : amount(manifest, chart, entry.filter, entry.total)}`);
    if (series.length > 3) {
      const ranked = [...series].sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
      return `${ranked[0]!.label} is highest with ${amount(manifest, chart, ranked[0]!.filter, ranked[0]!.total)}. ${ranked.at(-1)!.label} is lowest with ${amount(manifest, chart, ranked.at(-1)!.filter, ranked.at(-1)!.total)}.`;
    }
    const pace = uneven ? ` They cover different numbers of days, so per day that is ${listNames(series.map((entry) => `${showExact(measure, (entry.total ?? 0) / entry.days)} for ${entry.label}`))}.` : "";
    if (series.length === 3) return `${listed.join(". ")}.${pace}`;
    const [first, second] = series.map((entry) => ({ name: entry.label, value: (entry.total ?? 0) / (uneven ? entry.days : 1) })) as [{ name: string; value: number }, { name: string; value: number }];
    const gap = Math.abs(first.value - second.value);
    return `${verdict(first, second, `${showExact(measure, gap)}${uneven || perDay ? " a day" : ""}`)} ${listed.join(". ")}.${pace}`;
  }

  const only = data.series[0]!;
  if (chart.shape === "number" || only.total === 0) return tellOne(manifest, chart, only.total);
  const known = data.keys.map((key, i) => ({ key, value: only.values[i] })).filter((entry): entry is { key: string; value: number } => typeof entry.value === "number");
  if (known.length === 1) return tellOne(manifest, chart, only.total);
  const time = ["day", "week", "month", "weekday", "hour"].includes(chart.by);
  if (chart.lead === "trend" && ["day", "week", "month"].includes(chart.by)) return tellChange(manifest, chart, known.map((entry) => entry.key), only);
  const ranked = [...known].sort((a, b) => b.value - a.value);
  const top = ranked[0]!;
  const last = ranked.at(-1)!;
  const adds = measure === "sales" || measure === "items" || ["outlet", "orderType", "payment", "day", "week", "month", "weekday", "hour"].includes(chart.by);
  const portion = (value: number) => (adds && measure !== "average" && !perDay && !["day", "week", "month"].includes(chart.by) && only.total ? `, ${percent(value / only.total)} of the total` : "");
  const whole = tellOne(manifest, chart, only.total);
  const total = measure === "average" || perDay || !adds ? "" : ` In total, ${/^[₹\d]/.test(whole) ? whole : whole.charAt(0).toLowerCase() + whole.slice(1)}`;
  const name = (key: string) => (chart.by === "hour" ? hourRange(Number(key), Number(key) + 1) : nameGroup(manifest, chart, key));
  const many = chart.by === "category";
  const say = (value: number) => amount(manifest, chart, chart.filter, value);

  const focus = known.filter((entry) => chart.focus?.includes(entry.key));
  if (focus.length && focus.length <= 3) {
    const lines = focus.map((entry) => {
      const place = ranked.indexOf(entry) + 1;
      const rank = place === 1 ? "first" : place === ranked.length ? "last" : `number ${place}`;
      const share = adds && measure !== "average" && !perDay && only.total ? `${name(entry.key)} ${many ? "make" : "makes"} up ${percent(entry.value / only.total)} of ${measure === "sales" ? "sales" : measure === "orders" ? "orders" : "items sold"}, with ${say(entry.value)}` : `${name(entry.key)}: ${say(entry.value)}`;
      return `${share}. That is ${rank} of ${ranked.length}.`;
    });
    return `${lines.join(" ")}${total}`;
  }
  if (top.value / (last.value || 1) - 1 < alike) return `${time ? "Hardly any difference" : "They are all about the same"}. ${name(top.key)} ${many ? "are" : "is"} just ahead with ${say(top.value)}, and ${name(last.key)} ${many ? "have" : "has"} ${say(last.value)}.${total}`;
  const highest = `${name(top.key)} ${time ? "was the highest" : many ? "come first" : "comes first"} with ${say(top.value)}${portion(top.value)}.`;
  const lowest = `${name(last.key)} ${time ? "was the lowest" : many ? "are last" : "is last"} with ${say(last.value)}${chart.lead === "low" ? portion(last.value) : ""}.`;
  return `${chart.lead === "low" ? `${lowest} ${highest}` : `${highest} ${lowest}`}${total}`;
}

function tellChange(manifest: Manifest, chart: Chart, keys: string[], series: ChartData["series"][number]): string {
  const values = keys.map((key, i) => ({ key, value: series.values[i] ?? 0 }));
  const what = { sales: "Sales", orders: "Orders", items: "Items sold", average: "The average bill" }[chart.measure];
  const where = tellPlace(manifest, chart.filter, new Set());
  const food = foodWords(manifest, chart.filter);
  const subject = `${what}${food ? ` of ${food}` : ""}`;
  if (values.length < 8) return `${subject} went from ${showExact(chart.measure, values[0]!.value)} to ${showExact(chart.measure, values.at(-1)!.value)} ${where}. That is too short a time to call it a trend.`;
  const half = Math.floor(values.length / 2);
  const mean = (list: typeof values) => list.reduce((sum, entry) => sum + entry.value, 0) / list.length;
  const spread = (list: typeof values) => list.reduce((sum, entry) => sum + (entry.value - mean(list)) ** 2, 0) / (list.length - 1);
  const early = values.slice(0, half);
  const late = values.slice(-half);
  const change = mean(early) ? mean(late) / mean(early) - 1 : 0;
  const doubt = Math.sqrt(spread(early) / half + spread(late) / half);
  const each = chart.measure === "average" ? "" : " a day";
  const [then, now] = [early, late].map((list) => `${showExact(chart.measure, Math.round(mean(list)))}${each}`) as [string, string];
  const verb = chart.measure === "average" ? "was" : "were";
  if (Math.abs(mean(late) - mean(early)) <= 1.96 * doubt) return `No clear change. ${subject} averaged ${then} in the first half and ${now} in the second, ${where}. A difference that small is normal day-to-day movement.`;
  return `${change > 0 ? "Yes, going up" : "Going down"}. ${subject} ${verb} ${percent(Math.abs(change))} ${change > 0 ? "higher" : "lower"} in the second half than in the first: ${now} against ${then}, ${where}.`;
}

export type Story = { chart: Chart; coloured: Map<string, number>; caption: string };

const nearby = 7;
const longest = 62;

function without(filter: Filter, ...keys: (keyof Filter)[]): Filter {
  const next = { ...filter };
  for (const key of keys) delete next[key];
  return next;
}

function isWholeMonth(manifest: Manifest, { from, to }: Filter): boolean {
  if (from === undefined || to === undefined || to - from > 31) return false;
  const first = toDate(manifest.firstDay, from);
  const next = toDate(manifest.firstDay, to + 1);
  return first.getUTCDate() === 1 && next.getUTCDate() === 1;
}
const lengthOf = (manifest: Manifest, filter: Filter) => (filter.to ?? manifest.days - 1) - (filter.from ?? 0) + 1;
const single = (list: string[] | undefined) => list?.length === 1;

function tellSingle(manifest: Manifest, chart: Chart): Story | undefined {
  const { filter, measure } = chart;
  const make = (next: Partial<Chart>, coloured: [string, number][], caption: string): Story => ({ chart: tidyChart(manifest, { measure, by: "day", shape: "column", perDay: false, filter, ...next }), coloured: new Map(coloured), caption });
  const { from, to } = filter;
  const adds = measure !== "average";

  if (from !== undefined && from === to) {
    const day = longDate(toDate(manifest.firstDay, from));
    return make({ shape: "line", filter: { ...without(filter, "weekdays"), from: Math.max(0, from - nearby), to: Math.min(manifest.days - 1, from + nearby) } }, [[String(from), 0]], `${day} is marked, beside the days around it.`);
  }
  if (filter.hours) return make({ by: "hour", filter: without(filter, "hours") }, filter.hours.map((hour) => [String(hour), 0]), `${describeHours(filter.hours)} is in blue, against the rest of the day.`);
  if (filter.weekdays) return make({ by: "weekday", perDay: adds, filter: without(filter, "weekdays") }, filter.weekdays.map((day) => [String(day), 0]), `${describeWeekdays(filter.weekdays).replace(/^w/, "W")} are in blue${adds ? ", shown as an average day" : ""}.`);
  if (isWholeMonth(manifest, filter)) {
    const name = namePeriod(manifest, from!, to!);
    return make({ by: "month", perDay: adds, filter: without(filter, "from", "to") }, [[toIso(manifest.firstDay, from!).slice(0, 7), 0]], `${name} is in blue, beside the other months${adds ? ". Shown per day, because months differ in length" : ""}.`);
  }
  if (from !== undefined && lengthOf(manifest, filter) >= 3) return make({ by: lengthOf(manifest, filter) > longest ? "week" : "day", shape: "line", perDay: adds && lengthOf(manifest, filter) > longest }, [], `${lengthOf(manifest, filter) > longest ? "Week by week" : "Day by day"} across those dates.`);
  if (single(filter.outlets)) return make({ by: "outlet", shape: "bar", filter: without(filter, "outlets") }, [[filter.outlets![0]!, 0]], `${filter.outlets![0]} is in blue, beside the other outlets.`);
  if (single(filter.orderTypes) && adds) return make({ by: "orderType", shape: "donut", filter: without(filter, "orderTypes") }, [[filter.orderTypes![0]!, 0]], `${filter.orderTypes![0]} as a share of all orders.`.replace("all orders", measure === "orders" ? "all orders" : measure === "sales" ? "all sales" : "all items sold"));
  if (single(filter.payments) && adds) return make({ by: "payment", shape: "donut", filter: without(filter, "payments") }, [[filter.payments![0]!, 0]], `${nameOf(filter.payments![0]!)} as a share of ${measure === "orders" ? "all orders" : measure === "sales" ? "all sales" : "all items sold"}.`);
  if (single(filter.categories) && !filter.items) return make({ by: "category", shape: measure === "sales" || measure === "items" ? "donut" : "bar", filter: without(filter, "categories") }, [[filter.categories![0]!, 0]], `${filter.categories![0]} beside the rest of the menu.`);
  if (single(filter.items)) {
    const category = manifest.menu.find((entry) => entry.item === filter.items![0])!.category;
    return make({ by: "item", shape: "bar", filter: { ...without(filter, "items"), categories: [category] } }, [[filter.items![0]!, 0]], `${filter.items![0]} is in blue, beside the other ${category.toLowerCase()}.`);
  }
  if (from === undefined) return make({ by: "month", perDay: adds }, [], `Month by month${adds ? ", as an average day" : ""}.`);
  return undefined;
}

function tellSides(manifest: Manifest, chart: Chart): Story | undefined {
  const { measure } = chart;
  const sides = chart.sides ?? chart.periods?.map((period) => ({ ...chart.filter, ...period }));
  if (!sides || sides.length < 2) return undefined;
  const differing = [...differences(sides)];
  if (differing.length !== 1) return undefined;
  const first = sides[0]!;
  const adds = measure !== "average";
  const make = (next: Partial<Chart>, coloured: [string, number][], caption: string): Story => ({ chart: tidyChart(manifest, { measure, by: "day", shape: "column", perDay: false, filter: first, ...next }), coloured: new Map(coloured), caption });
  const overlaps = (keys: string[]) => new Set(keys).size !== keys.length;
  const listed = (key: "outlets" | "orderTypes" | "payments" | "categories" | "items") => (sides.every((side) => single(side[key])) ? sides.map((side, i): [string, number] => [side[key]![0]!, i]) : undefined);

  switch (differing[0]) {
    case "hours": {
      const keys = sides.flatMap((side, i) => (side.hours ?? []).map((hour): [string, number] => [String(hour), i]));
      if (sides.some((side) => !side.hours) || overlaps(keys.map(([key]) => key))) return undefined;
      return make({ by: "hour", filter: without(first, "hours") }, keys, "The whole day by hour, with the times you asked about in colour.");
    }
    case "weekdays": {
      const keys = sides.flatMap((side, i) => (side.weekdays ?? []).map((day): [string, number] => [String(day), i]));
      if (sides.some((side) => !side.weekdays) || overlaps(keys.map(([key]) => key))) return undefined;
      return make({ by: "weekday", perDay: adds, filter: without(first, "weekdays") }, keys, `Every day of the week${adds ? ", as an average day" : ""}, coloured by group.`);
    }
    case "dates": {
      if (sides.some((side) => side.from === undefined)) return undefined;
      const start = Math.min(...sides.map((side) => side.from!));
      const end = Math.max(...sides.map((side) => side.to!));
      if (sides.every((side) => side.from === side.to)) {
        if (end - start > 45) return undefined;
        const edge = Math.max(0, Math.min(3, Math.floor((20 - (end - start)) / 2)));
        return make({ shape: "line", filter: { ...without(first, "weekdays"), from: Math.max(0, start - edge), to: Math.min(manifest.days - 1, end + edge) } }, sides.map((side, i) => [String(side.from), i]), "The days you asked about are marked, among the days around them.");
      }
      if (sides.length > 2 && sides.every((side) => isWholeMonth(manifest, side))) return make({ by: "month", perDay: adds, filter: without(first, "from", "to") }, sides.map((side) => [toIso(manifest.firstDay, side.from!).slice(0, 7), 0]), `The months you asked about are in blue${adds ? ". Shown per day, because months differ in length" : ""}.`);
      const lengths = sides.map((side) => lengthOf(manifest, side));
      if (Math.min(...lengths) < 5 || Math.max(...lengths) > longest || first.weekdays) return undefined;
      return make({ sides, shape: "line", filter: {} }, [], "Day by day, one line for each period, starting from its first day.");
    }
    case "outlets": {
      const keys = listed("outlets");
      return keys && make({ by: "outlet", shape: "bar", filter: without(first, "outlets") }, keys, "All the outlets, with the ones you asked about in colour.");
    }
    case "orderTypes": {
      const keys = listed("orderTypes");
      return keys && make({ by: "orderType", shape: adds ? "donut" : "bar", filter: without(first, "orderTypes") }, keys, adds ? "Each part of the ring is a share of the total." : "Every order type, with the ones you asked about in colour.");
    }
    case "payments": {
      const keys = listed("payments");
      return keys && make({ by: "payment", shape: adds ? "donut" : "bar", filter: without(first, "payments") }, keys, adds ? "Each part of the ring is a share of the total." : "Every way of paying, with the ones you asked about in colour.");
    }
    case "food": {
      const length = lengthOf(manifest, first);
      if (first.weekdays || length < 14) return undefined;
      const by = length > 200 ? "month" : length > longest ? "week" : "day";
      return make({ sides, by, shape: "line", perDay: adds && by !== "day", filter: {} }, [], `${by === "month" ? "Month by month" : by === "week" ? "Week by week" : "Day by day"}${adds && by !== "day" ? ", as an average day" : ""}.`);
    }
  }
  return undefined;
}

export function chooseStory(manifest: Manifest, chart: Chart): Story | undefined {
  if (chart.shape !== "number" || chart.plain || chart.split) return undefined;
  return chart.sides || chart.periods ? tellSides(manifest, chart) : tellSingle(manifest, chart);
}

export function suggestNext(manifest: Manifest, chart: Chart): string[] {
  const { filter } = chart;
  const ideas: string[] = [];
  if (chart.sides || chart.split || chart.periods) {
    if (chart.by !== "hour") ideas.push("Show that by time of day");
    if (chart.measure !== "sales") ideas.push("And in money?");
    else ideas.push("How many orders was that?");
    ideas.push("Show it as a table");
    return ideas;
  }
  if (filter.outlets?.length === 1) ideas.push(`Compare that with ${manifest.outlets.find((name) => name !== filter.outlets![0] && name !== "HSR Layout")}`);
  else if (!filter.outlets && chart.by !== "outlet") ideas.push("Which outlet did best?");
  if (filter.from !== undefined && filter.from === filter.to) {
    if (filter.to! < manifest.days - 1) ideas.push("What about the next day?");
  } else if (filter.from !== undefined && filter.from > 0) ideas.push("Compare that with the time before");
  if (chart.by !== "hour" || chart.shape === "number") ideas.push("What time was busiest?");
  if (chart.measure === "items" || chart.measure === "orders") ideas.push("How much money was that?");
  if (ideas.length < 3 && chart.by !== "item") ideas.push("What were the top items?");
  return ideas.slice(0, 3);
}

const monthWords = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const placeWords: Record<string, string[]> = { "HSR Layout": ["hsr"], Indiranagar: ["indiranagar", "indranagar"], "JP Nagar": ["jp nagar", "jpnagar", "jp"], Koramangala: ["koramangala", "kormangala", "koramangla"], "MG Road": ["mg road", "mg"], Whitefield: ["whitefield", "white field"] };

export type Named = Pick<Filter, "outlets" | "categories" | "items" | "orderTypes" | "payments">;

const plainText = (question: string) => ` ${question.toLowerCase().replace(/[^a-z0-9₹+ ]+/g, " ").replace(/\s+/g, " ").trim()} `;

export function findNames(manifest: Manifest, question: string): Named {
  const text = plainText(question);
  const has = (word: string) => text.includes(` ${word} `) || text.includes(` ${word}s `);
  const items = manifest.menu.map((entry) => entry.item).filter((name) => has(plainText(name).trim()));
  const rest = items.reduce((left, name) => left.replaceAll(plainText(name).trim(), " "), text);
  const left = (word: string) => rest.includes(` ${word} `) || rest.includes(` ${word}s `);
  const named: Named = {
    outlets: manifest.outlets.filter((name) => (placeWords[name] ?? [name.toLowerCase()]).some(has)),
    categories: [...new Set(manifest.menu.map((entry) => entry.category))].filter((name) => left(name.toLowerCase().replace(/s$/, "")) || left(name.toLowerCase())).sort(),
    items: items.filter((name) => !items.some((other) => other !== name && plainText(other).includes(plainText(name)))),
    orderTypes: manifest.orderTypes.filter((name) => has(name.toLowerCase().replace("-", " ")) || (name === "Takeaway" && has("take away"))),
    payments: manifest.payments.filter((name) => name !== "Cash/Card/Coupon" && has(nameOf(name).toLowerCase())),
  };
  for (const key of Object.keys(named) as (keyof Named)[]) if (!named[key]!.length) delete named[key];
  return named;
}

export function findMonths(question: string): number[] {
  const text = plainText(question);
  return monthWords.flatMap((month, at) => (new RegExp(` (${month}|${month.slice(0, 3)}${at === 8 ? "|sept" : ""}) `).test(text) && !(at === 4 && / (may i|you may|may be) /.test(text)) ? [at] : []));
}

export const mentionsRecent = (question: string) => /\b(yesterday|today|last (week|month|\d+ days)|this (week|month)|past (week|month|\d+ days))\b/i.test(question);

const plainWords = new Set(
  "a an the of in on at for by with and or vs versus against compare compared comparison difference between that it this them those same what whats about how many much did do does we i me my our us you please can could show tell give get find was were is are be been has had there all total number amount count sold sell sells selling sale sales revenue money made make makes earn earned earns order orders bill bills average aov item items dish dishes product products unit units quantity outlet outlets branch branches store stores shop which most best top popular least worst lowest highest slowest quietest busy busiest peak rush hour hours time times day days daily week weekly month monthly weekday weekdays weekend weekends each every per trend payment payments pay paid type types category categories menu lunch dinner last whole year instead also too only just than from burger town then now".split(" "),
);

function understands(manifest: Manifest, text: string, named: Named): boolean {
  let rest = text;
  for (const name of [...(named.items ?? []), ...(named.categories ?? []), ...(named.orderTypes ?? []), ...(named.payments ?? []).map(nameOf)]) {
    const word = plainText(name).trim();
    for (const form of [`${word}s`, word, word.replace(/s$/, ""), word.replace("takeaway", "take away")]) rest = rest.replaceAll(` ${form} `, " ");
  }
  for (const name of named.outlets ?? []) for (const word of placeWords[name] ?? [name.toLowerCase()]) rest = rest.replaceAll(` ${word} `, " ");
  rest = rest.replace(/ last \d{1,3} days? /g, " ");
  for (const month of monthWords) {
    const word = `(?:${month}|${month.slice(0, 3)}|sept)`;
    rest = rest.replace(new RegExp(` \\d{1,2}(?:st|nd|rd|th)? (?:of )?${word} `, "g"), " ").replace(new RegExp(` ${word} \\d{1,2}(?:st|nd|rd|th)? `, "g"), " ").replace(new RegExp(` ${word} `, "g"), " ");
  }
  rest = rest.replace(/ 202[56] /g, " ");
  return rest.trim().split(" ").every((word) => !word || plainWords.has(word));
}

export function readPlainQuestion(manifest: Manifest, question: string, previous?: Chart): Chart | undefined {
  const text = plainText(question);
  if (/\b(profit|cost|margin|customers?|staff|discount|forecast|predict|why|above|below|more than|less than|together)\b/.test(text)) return undefined;
  const named = findNames(manifest, question);
  if (!understands(manifest, text, named) || /\b(last|this) (week|month|year)\b/.test(text)) return undefined;
  if (/\bhow many outlets?\b/.test(text) || (/\blunch\b/.test(text) && /\bdinner\b/.test(text)) || (/\baverage\b/.test(text) && !/\baverage (bill|order )/.test(text)) || (/\borders?\b/.test(text) && /\b(sales|money|revenue)\b/.test(text))) return undefined;
  if (/\b(each|every|all|per) outlets?\b/.test(text) && /\b(day|week|month|hour|time)\b/.test(text)) return undefined;
  const { outlets = [], categories = [], items = [], orderTypes = [], payments = [] } = named;
  const filter: Filter = {};
  if (outlets.length) filter.outlets = outlets;
  if (items.length) filter.items = items;
  else if (categories.length) filter.categories = categories;
  if (orderTypes.length) filter.orderTypes = orderTypes;
  if (payments.length) filter.payments = payments;
  if (/\blunch\b/.test(text)) filter.hours = [12, 13];
  if (/\bdinner\b/.test(text)) filter.hours = [19, 20, 21];
  if (/\bweekends?\b/.test(text) && !/\bweekdays?\b/.test(text)) filter.weekdays = [5, 6];

  const start = Date.parse(`${manifest.firstDay}T00:00:00Z`);
  const last = manifest.days - 1;
  const found: { from: number; to: number }[] = [];
  let outside = false;
  monthWords.forEach((month, at) => {
    const word = `(?:${month}|${month.slice(0, 3)}|sept)`.replace(at === 8 ? "" : "|sept", "");
    const match = text.match(new RegExp(` (\\d{1,2})(?:st|nd|rd|th)? (?:of )?${word} (20\\d\\d )?`)) ?? text.match(new RegExp(` ${word} (\\d{1,2})(?:st|nd|rd|th)? (20\\d\\d )?`));
    const whole = match ? undefined : text.match(new RegExp(` ${word} (20\\d\\d )?`));
    if (!match && !whole) return;
    const given = (match?.[2] ?? whole?.[1])?.trim();
    const day = match ? Number(match[1]) : 1;
    const dayOf = (year: number, date: number) => Math.round((Date.UTC(year, at, date) - start) / 86_400_000);
    const firstYear = new Date(start).getUTCFullYear();
    const options = (given ? [Number(given)] : [firstYear, firstYear + 1]).map((year) => (match ? { from: dayOf(year, day), to: dayOf(year, day) } : { from: dayOf(year, 1), to: dayOf(year + (at === 11 ? 1 : 0), 1) + (at === 11 ? new Date(Date.UTC(year, 12, 1)).getUTCDate() - 1 : 0) }));
    if (!match) for (const option of options) option.to = Math.round((Date.UTC(new Date(start + option.from * 86_400_000).getUTCFullYear(), at + 1, 1) - start) / 86_400_000) - 1;
    const inside = options.reverse().find((option) => option.to >= 0 && option.from <= last && (match ? new Date(Date.UTC(firstYear, at, day)).getUTCMonth() === at : true));
    if (inside) found.push({ from: Math.max(0, inside.from), to: Math.min(last, inside.to) });
    else outside = true;
  });
  if (outside || /\b(19|20)\d\d\b/.test(text) && !/\b202[56]\b/.test(text)) return undefined;
  const recent = text.match(/ last (\d{1,3}) days? /);
  if (recent && Number(recent[1]) > 0 && Number(recent[1]) <= manifest.days) found.push({ from: manifest.days - Number(recent[1]), to: last });

  const lists = [outlets, items, categories, orderTypes, payments, found].filter((list) => list.length > 1).length;
  if (lists > 1) return undefined;
  const several = lists === 1;
  const follows = previous && !several && (/\b(that|it|this|them|those|same|instead|also|too|what about|how about)\b/.test(text) || text.startsWith(" and "));
  const base: Filter = follows ? { ...(previous.sides?.[0] ?? previous.filter) } : {};
  const compares = /\b(compare|compared|versus|vs|against|difference)\b/.test(text);
  const measure: Measure | undefined = /\b(average bill|average order|aov|bill size)\b/.test(text) ? "average" : (/\borders?\b/.test(text) && !/\border type/.test(text)) || /\b(busy|busiest|peak|rush)\b/.test(text) ? "orders" : /\b(money|sales|revenue|earn\w*|made|make)\b/.test(text) ? "sales" : /\b(how many|sold|sell|sells|selling|units?|quantity|popular)\b/.test(text) ? "items" : undefined;
  const by: Chart["by"] | undefined = /\b(which|top|best|each|every|per|by) (outlet|branch|store)/.test(text) ? "outlet" : /\b(top|best|least|worst|lowest|highest|which|popular|by) ?(selling )?(item|dish|product)/.test(text) ? "item" : /\b(hours?|time|busiest|peak|rush)\b/.test(text) ? "hour" : /\b(weekdays?|day of the week)\b/.test(text) ? "weekday" : /\b(month|monthly)\b/.test(text) ? "month" : /\b(week|weekly)\b/.test(text) ? "week" : /\b(daily|day by day|each day|every day|trend|by day)\b/.test(text) ? "day" : /\b(payment|pay)\b/.test(text) ? "payment" : /\border types?\b/.test(text) ? "orderType" : /\bcategor/.test(text) ? "category" : undefined;
  if (!Object.keys(filter).length && !found.length && !measure && !by) return undefined;
  const merged: Filter = { ...base, ...filter, ...(found.length === 1 && { from: found[0]!.from, to: found[0]!.to }) };
  if (filter.items) delete merged.categories;
  if (filter.categories) delete merged.items;
  const chart: Chart = { measure: measure ?? (follows ? previous!.measure : "sales"), by: by ?? (follows ? previous!.by : "day"), shape: by ? shapesFor({ measure: measure ?? "sales", by, perDay: false, filter: merged })[0]! : "number", perDay: by === "weekday", ...(/\b(worst|least|lowest|slowest|quietest)\b/.test(text) && { lead: "low" as const }), filter: merged };
  const varied = (key: "outlets" | "items" | "categories" | "orderTypes" | "payments") => (filter[key]?.length ?? 0) > 1;
  if (follows && previous!.sides && !Object.keys(filter).length && !found.length) chart.sides = previous!.sides;
  else if (found.length > 1) chart.sides = found.map((dates) => ({ ...merged, ...dates }));
  else if (compares && follows) chart.sides = [previous!.sides?.[0] ?? previous!.filter, merged];
  else {
    const key = (["outlets", "items", "categories", "orderTypes", "payments"] as const).find((name) => compares && varied(name));
    if (key) chart.sides = filter[key]!.map((name) => ({ ...merged, [key]: [name] }));
  }
  if (chart.sides && new Set(chart.sides.map((side) => JSON.stringify(side))).size < 2) delete chart.sides;
  return tidyChart(manifest, chart);
}

const small = 30;

export function tellShare(part: number, whole: number, filter: Filter): string {
  const share = part / whole;
  const period = filter.from === undefined ? "the whole year" : "these dates";
  if (share < 0.01) return `A very small part of all sales in ${period}.`;
  return `${percent(share)} of all sales in ${period}. That is ₹${Math.round(share * 100)} of every ₹100.`;
}

export const tellSmall = (orders: number) => (orders > 0 && orders < small ? `Only ${orders} ${orders === 1 ? "order matches" : "orders match"}, so treat any pattern here as a hint, not a fact.` : undefined);

export function tellOutlets(everyone: Summary["outlets"], filter: Filter, days: number): string {
  const ranked = [...everyone].sort((a, b) => b.revenue - a.revenue);
  if (ranked.length === 0) return "No outlet has orders here.";
  if (ranked.length === 1) return `Only ${ranked[0]!.key} has orders here.`;
  const bills = ranked.map((outlet) => outlet.revenue / outlet.orders);
  const sameBill = Math.max(...bills) / Math.min(...bills) - 1 < alike;
  const chosen = filter.outlets;
  if (chosen?.length === 1) {
    const at = ranked.findIndex((outlet) => outlet.key === chosen[0]);
    const outlet = ranked[at];
    if (!outlet) return `${chosen[0]} has no orders here.`;
    const place = at === 0 ? "comes first" : at === ranked.length - 1 ? "comes last" : `is number ${at + 1}`;
    return `${outlet.key} ${place} of ${ranked.length} outlets, with about ${rate(outlet.orders / days)} orders a day.${sameBill ? " The average bill is almost the same everywhere, so the difference is the number of orders." : ""}`;
  }
  const top = ranked[0]!;
  const last = ranked.at(-1)!;
  return `${top.key}, with about ${rate(top.orders / days)} orders a day. ${last.key} is lowest with about ${rate(last.orders / days)}.${sameBill ? " The average bill is almost the same everywhere, so what differs is the number of orders." : ""}`;
}

export function tellHours(everyHour: Summary["hours"], filter: Filter, usual: Summary["hours"]): string {
  const total = everyHour.reduce((sum, hour) => sum + hour.orders, 0);
  if (!total) return "There are no orders here.";
  if (filter.hours) {
    const share = everyHour.filter((hour) => filter.hours!.includes(hour.key)).reduce((sum, hour) => sum + hour.orders, 0) / total;
    return `You chose ${describeHours(filter.hours)}. ${percent(share)} of orders come in then.`;
  }
  const busy = busiestWindow(everyHour)!;
  const normal = busiestWindow(usual);
  const narrowed = filter.outlets || filter.items || filter.categories || filter.orderTypes || filter.payments;
  const compared = narrowed && normal && total >= enough ? (normal.from === busy.from ? " That is the same rush as the rest of the business." : ` Across the whole business it is ${hourRange(normal.from, normal.from + windowHours)}.`) : "";
  return `Mostly between ${hourSpan(busy.from, busy.from + windowHours)}, when ${percent(busy.share)} of orders come in.${compared}`;
}

export function tellWeekdays(perDay: (number | null)[]): string {
  const known = perDay.map((value, day) => ({ value, day })).filter((entry): entry is { value: number; day: number } => entry.value !== null);
  if (known.length < 7) return "These dates do not cover a full week.";
  const ranked = [...known].sort((a, b) => b.value - a.value);
  const top = ranked[0]!;
  const last = ranked.at(-1)!;
  if (!top.value) return "There are no orders here.";
  if (last.value / top.value > 0.95) return "Every day is about as busy as the next, weekends included.";
  return `${weekdays[top.day]} has the most, with about ${rate(top.value)} orders. ${weekdays[last.day]} has the fewest, about ${rate(last.value)}.`;
}

export function tellFood(items: Summary["items"], byMoney: boolean): string {
  if (!items.length) return "Nothing was sold here.";
  const amount = (item: Summary["items"][number]) => (byMoney ? item.revenue : item.units);
  const total = items.reduce((sum, item) => sum + amount(item), 0);
  const top = [...items].sort((a, b) => amount(b) - amount(a))[0]!;
  const first = byMoney ? `${top.key} brings in the most money, ${shortRupees(top.revenue)}.` : `${top.key} sells the most, ${count(top.units)} in all.`;
  if (!byMoney || items.length <= 5 || !total) return first;
  return `${first} Just ${itemsForHalf(items, total)} of ${items.length} items bring in half of the money.`;
}

export function tellMix(groups: Summary["orderTypes"], kind: "order" | "pay"): string {
  const total = groups.reduce((sum, group) => sum + group.orders, 0);
  if (!total) return "There are no orders here.";
  const top = [...groups].sort((a, b) => b.orders - a.orders)[0]!;
  const share = top.orders / total;
  const amount = share > 0.995 ? "All" : percent(share);
  return kind === "order" ? `${amount} of orders are ${nameOf(top.key).toLowerCase()}.` : `${amount} of orders are paid by ${top.key === "Cash/Card/Coupon" ? "cash, card or coupon" : nameOf(top.key)}.`;
}

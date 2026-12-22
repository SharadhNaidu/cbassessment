import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { calculateChart, comparesDates, readChart, readFilter, seriesLimit, shapesFor, splitValues, tidyChart, type Chart, type ChartData, type Engine, type Filter, type Shape, type Split, type Summary, type TableRow } from "../../../engine/client.ts";
import { askAi, fetchInsights, type SiteManifest } from "../data.ts";
import { count, dateRange, hourRange, longDate, monthName, rupees, saveCsv, toDate, weekdays } from "../format.ts";
import { answerChart, chooseStory, describeChart, groupLabels, measureLabels, nameAllSeries, nameGroup, namePeriod, pickFacts, showExact, showShort, titleChart, findNames, readContext, readFacts, readPlainQuestion, suggestNext, nameOf, type Fact } from "../story.ts";
import { BarChart } from "./BarChart.tsx";
import { Icon, SolidIcon, Toggle, type IconName, type SolidIconName } from "./Filters.tsx";
import { HourChart } from "./HourChart.tsx";
import { LineChart, TimeChart, type Pin, type Point, type Tick, type Unit } from "./LineChart.tsx";
import { ShareChart } from "./ShareChart.tsx";

export const palette = Array.from({ length: seriesLimit }, (_, i) => `var(--series-${i + 1})`);

const settleTime = 700;

const factIcons: Record<string, SolidIconName> = { share: "share", rank: "rank", top_outlet: "outlet", last_outlet: "outlet", busy_hours: "clock", quiet_hour: "quiet", best_day: "bestDay", worst_day: "slowDay", best_month: "month", top_item: "item", popular_item: "loved", half: "half", top_category: "menu", drinks: "drink", desserts: "dessert", sides: "side", combos: "combo", order_type: "menu", bill: "bill" };
const iconFor = ({ id, value }: Fact): SolidIconName => (id === "trend" ? (value.endsWith("higher") ? "up" : value.endsWith("lower") ? "down" : "flat") : (factIcons[id] ?? "ai"));

function FactList({ facts }: { facts: Fact[] }) {
  return (
    <ol class="facts">
      {facts.map((fact) => (
        <li key={fact.id}>
          <SolidIcon name={iconFor(fact)} />
          <div>
            <strong>{fact.value}</strong>
            <p>{fact.sentence}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Highlights({ facts, filter, ready }: { facts: Fact[]; filter: Filter; ready: boolean }) {
  const [choice, setChoice] = useState<{ key: string; ids?: string[] }>();
  const key = JSON.stringify(filter);
  const current = choice?.key === key;
  const waiting = ready && !current && facts.length > 0;

  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const timer = setTimeout(() => {
      fetchInsights(key).then(
        ({ ids }) => live && setChoice({ key, ids }),
        () => live && setChoice({ key }),
      );
    }, settleTime);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, waiting]);

  return (
    <section class="panel highlights" aria-busy={waiting} data-choosing={waiting}>
      <h2>
        <SolidIcon name="ai" />
        AI insights
        {waiting && (
          <span class="thinking" role="status" aria-label="Looking for what matters">
            <i />
            <i />
            <i />
          </span>
        )}
      </h2>
      {facts.length === 0 ? <p class="answer">There are too few orders here to pick out a pattern.</p> : <FactList facts={pickFacts(facts.filter((fact) => fact.id !== "share"), current ? choice.ids : undefined)} />}
      <p class="note">{current && !choice.ids ? "Calculated from your sales." : `Calculated from your sales. AI picks which of ${facts.length} facts matter most here.`}</p>
    </section>
  );
}

function makeTicks(manifest: SiteManifest, chart: Chart, keys: string[]): Tick[] {
  const last = Math.max(1, keys.length - 1);
  if (!comparesDates(chart) && (chart.by === "day" || chart.by === "week")) {
    const start = chart.filter.from ?? 0;
    const dayOf = (i: number) => (chart.by === "day" ? Number(keys[i]) : start + i * 7);
    if (dayOf(keys.length - 1) - dayOf(0) > 60) {
      const seen = new Set<string>();
      return keys.flatMap((_, i) => {
        const date = toDate(manifest.firstDay, dayOf(i));
        const label = monthName(date) + (date.getUTCMonth() === 0 ? ` ${date.getUTCFullYear()}` : "");
        const month = `${label}${date.getUTCFullYear()}`;
        const fresh = !seen.has(month) && date.getUTCDate() <= 7;
        seen.add(month);
        return fresh ? [{ at: i / last, label }] : [];
      });
    }
  }
  const every = Math.ceil(keys.length / 5);
  return keys.flatMap((key, i) => {
    if (i % every !== 0) return [];
    const date = chart.by === "day" && !comparesDates(chart) ? toDate(manifest.firstDay, Number(key)) : chart.by === "week" ? toDate(manifest.firstDay, (chart.filter.from ?? 0) + i * 7) : undefined;
    const name = nameGroup(manifest, chart, key);
    return [{ at: keys.length === 1 ? 0.5 : i / last, label: date ? `${date.getUTCDate()} ${monthName(date)}` : chart.by === "weekday" ? name.slice(0, 3) : name }];
  });
}

function PlainChart({ manifest, chart, data, hint, limit = 10, coloured, onPick }: { onPick?: (key: string) => void; coloured?: Map<string, number>; manifest: SiteManifest; chart: Chart; data: ChartData; hint?: string; limit?: number }) {
  const names = data.keys.map((key) => nameGroup(manifest, chart, key));
  const seriesNames = nameAllSeries(manifest, chart, data);
  const many = data.series.length > 1;
  const marked = !many && coloured && coloured.size > 0 ? coloured : undefined;
  const colorOf = (key: string) => (marked ? (marked.has(key) ? palette[marked.get(key)!] : "var(--rest)") : undefined);
  const exact = (value: number | null) => showExact(chart.measure, value) + (chart.perDay && value !== null ? " a day" : "");
  const short = (value: number) => showShort(chart.measure, value);
  const legend = many && (chart.shape === "bar" || chart.shape === "column") && (
    <ul class="legend">
      {seriesNames.map((name, i) => (
        <li key={name}>
          <i style={{ background: palette[i] }} />
          {name}
        </li>
      ))}
    </ul>
  );

  if (chart.shape === "line") return <LineChart lines={data.series.map((series, i) => ({ name: seriesNames[i]!, color: palette[i]!, values: series.values }))} names={names} ticks={makeTicks(manifest, chart, data.keys)} exact={exact} short={short} label={titleChart(manifest, chart)} hint={hint ?? "Slide along the chart to read any point."} marks={marked && data.keys.flatMap((key, i) => (marked.has(key) ? [{ at: i, label: exact(data.series[0]!.values[i]!), color: palette[marked.get(key)!]!, below: (data.series[0]!.values[i] ?? 0) < (data.series[0]!.values[i - 1] ?? 0) && (data.series[0]!.values[i] ?? 0) < (data.series[0]!.values[i + 1] ?? 0) }] : []))} />;
  if (chart.shape === "column") {
    const columns = data.keys.map((key, i) => ({
      key,
      label: names[i]!,
      short: chart.by === "hour" ? String(Number(key) % 12 || 12) : chart.by === "weekday" || chart.by === "month" ? names[i]!.slice(0, 3) : "",
      values: data.series.map((series) => series.values[i]!),
      texts: data.series.map((series) => exact(series.values[i]!)),
      color: colorOf(key),
    }));
    return (
      <>
        {legend}
        <HourChart columns={columns} colors={palette} hint={hint ?? "Tap a column to read it."} names={many ? seriesNames : []} onPick={onPick} />
      </>
    );
  }
  if (chart.shape === "bar") {
    const bars = data.keys.map((key, i) => ({ key, label: names[i]!, values: data.series.map((series) => series.values[i]!), texts: data.series.map((series) => exact(series.values[i]!)), color: colorOf(key) }));
    return (
      <>
        {legend}
        <BarChart bars={bars} colors={palette} limit={limit} onPick={onPick} action="Look inside" />
      </>
    );
  }
  if (chart.shape === "number") {
    if (!many) return <p class="big-number">{exact(data.series[0]!.total)}</p>;
    return <BarChart colors={palette} bars={data.series.map((series, i) => ({ key: String(i), label: seriesNames[i]!, values: [series.total], texts: [exact(series.total)] }))} />;
  }
  if (chart.shape === "donut") return <ShareChart slices={data.keys.map((key, i) => ({ key, label: names[i]!, value: data.series[0]!.values[i] ?? 0, text: exact(data.series[0]!.values[i]!), color: palette[i]! }))} chosen={marked && [...marked.keys()]} onPick={onPick} action="Look inside" />;
  return (
    <div class="scroll" tabIndex={0} role="region" aria-label={titleChart(manifest, chart)}>
      <table>
        <thead>
          <tr>
            <th scope="col">{groupLabels[chart.by]}</th>
            {data.series.map((_, i) => (
              <th scope="col" class="number" key={i}>
                {seriesNames[i] || measureLabels[chart.measure]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.keys.map((key, i) => (
            <tr key={key}>
              <th scope="row">{names[i]}</th>
              {data.series.map((series, at) => (
                <td class="number" key={at}>
                  {exact(series.values[i]!)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const calendarUnits: Record<string, Unit> = { day: "day", week: "week", month: "month" };

function TimeView({ manifest, chart, data, summarise, ready, coloured, note, onUse, tall }: { manifest: SiteManifest; chart: Chart; data: ChartData; summarise: (filter: Filter) => Summary; ready: boolean; coloured?: Map<string, number>; note?: string; onUse?: (from: number, to: number) => void; tall?: boolean }) {
  const relative = comparesDates(chart);
  const { measure } = chart;
  const adds = measure !== "average";
  const base = calendarUnits[chart.by]!;
  const id = JSON.stringify([chart, ready]);
  const tracks = data.series.map((series) => ({ filter: series.filter, start: series.period?.from ?? series.filter.from ?? 0, end: series.period?.to ?? series.filter.to ?? manifest.days - 1 }));
  const length = Math.max(...tracks.map((track) => track.end - track.start + 1));
  const origin = tracks[0]!.start;
  const names = nameAllSeries(manifest, chart, data);

  const load = useMemo(() => {
    const kept = new Map<string, Point[]>();
    const hours = new Map<number, Point[]>();
    const hoursOpen = Array.from({ length: 13 }, (_, i) => 11 + i);
    const dayName = (offset: number) => {
      if (relative) return `Day ${offset + 1}`;
      const date = toDate(manifest.firstDay, origin + offset);
      return `${weekdays[(date.getUTCDay() + 6) % 7]}, ${longDate(date)}`;
    };
    const readHours = (offset: number): Point[] => {
      const saved = hours.get(offset);
      if (saved) return saved;
      const found = tracks.map((track) => {
        const day = track.start + offset;
        if (day > track.end) return undefined;
        const summary = summarise({ ...track.filter, from: day, to: day });
        return new Map(summary.hours.map((hour) => [hour.key, hour]));
      });
      const made = hoursOpen.map((hour, i) => ({
        from: offset + i / hoursOpen.length,
        to: offset + (i + 1) / hoursOpen.length,
        name: `${hourRange(hour, hour + 1)}, ${dayName(offset)}`,
        values: found.map((track, k) => {
          const only = tracks[k]!.filter;
          if (!track || (only.hours && !only.hours.includes(hour)) || (only.weekdays && !track.size)) return null;
          const sums = track.get(hour);
          if (!adds) return sums?.orders ? sums.revenue / sums.orders : null;
          return sums ? { sales: sums.revenue, orders: sums.orders, items: sums.units, average: 0 }[measure] : 0;
        }),
      }));
      hours.set(offset, made);
      return made;
    };
    return (unit: Unit, from: number, to: number): Point[] => {
      if (unit === "hour") return Array.from({ length: Math.max(0, to - from) }, (_, i) => readHours(from + i)).flat();
      const saved = kept.get(unit);
      if (saved) return saved;
      const perDay = adds && unit !== "day" && (unit === base ? chart.perDay : true);
      const found = tracks.map((track) => {
        const { keys, series } = calculateChart(manifest, summarise, { measure, by: unit, shape: "line", perDay, filter: { ...track.filter, from: track.start, to: track.end } });
        const size = track.end - track.start + 1;
        return keys.map((key, i) => {
          let first: number;
          let last: number;
          if (unit === "day") first = last = Number(key) - track.start;
          else if (unit === "week") {
            first = Number(key) * 7;
            last = i === keys.length - 1 ? size - 1 : first + 6;
          } else {
            const month = new Date(`${key}-01T00:00:00Z`);
            const zero = toDate(manifest.firstDay, track.start).getTime();
            first = Math.max(0, Math.round((month.getTime() - zero) / 86_400_000));
            last = Math.min(size - 1, Math.round((Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1) - zero) / 86_400_000) - 1);
          }
          return { first, last, value: series[0]!.values[i]! };
        });
      });
      const starts = new Map<number, Point>();
      found.forEach((list, k) =>
        list.forEach(({ first, last, value }) => {
          const point = starts.get(first) ?? { from: first, to: last + 1, name: "", values: tracks.map(() => null) };
          point.to = Math.max(point.to, last + 1);
          point.values[k] = value;
          starts.set(first, point);
        }),
      );
      const points = [...starts.values()].sort((a, b) => a.from - b.from);
      for (const point of points) point.name = unit === "day" ? dayName(point.from) : relative ? `Days ${point.from + 1} to ${point.to}` : dateRange(toDate(manifest.firstDay, origin + point.from), toDate(manifest.firstDay, origin + point.to - 1));
      kept.set(unit, points);
      return points;
    };
  }, [id, summarise]);

  const bars = chart.shape === "column";
  const keys = coloured && coloured.size > 0 && data.series.length === 1 ? coloured : undefined;
  const pins: Pin[] = keys && !bars && chart.by === "day" && !relative ? [...keys].flatMap(([key, color]) => {
    const value = data.series[0]!.values[data.keys.indexOf(key)];
    return typeof value === "number" ? [{ at: Number(key) - origin + 0.5, value, label: showExact(measure, value), color: palette[color]! }] : [];
  }) : [];
  const monthOf = (offset: number) => toDate(manifest.firstDay, origin + offset).toISOString().slice(0, 7);
  const colorAt = keys && bars && chart.by === "month" ? (point: Point) => { const color = keys.get(monthOf(Math.floor((point.from + point.to) / 2))); return color === undefined ? "var(--rest)" : palette[color]; } : undefined;

  return (
    <TimeChart
      id={id}
      length={length}
      base={base}
      colors={palette}
      lineNames={names.map((name) => name || measureLabels[measure])}
      bars={bars}
      colorAt={colorAt}
      load={load}
      ready={ready}
      pins={pins}
      startDate={relative ? undefined : toDate(manifest.firstDay, origin)}
      exact={(value, unit) => showExact(measure, value) + (value !== null && adds && (unit === "week" || unit === "month") && (unit !== base || chart.perDay) ? " a day" : "")}
      short={(value) => showShort(measure, value)}
      label={titleChart(manifest, chart)}
      note={note}
      tall={tall}
      onUse={onUse && !relative && data.series.length === 1 ? (from, to) => onUse(origin + from, origin + to) : undefined}
    />
  );
}

const inside: Partial<Record<Chart["by"], Chart["by"][]>> = { outlet: ["category", "item", "hour"], category: ["item", "outlet", "hour"], item: ["outlet", "hour", "weekday"], orderType: ["outlet", "category", "item"], payment: ["outlet", "category", "item"], hour: ["item", "outlet"], weekday: ["hour", "item", "outlet"] };
const deepest = 4;

function narrow(chart: Chart, key: string): Filter {
  const { by, filter } = chart;
  if (by === "hour") return { ...filter, hours: [Number(key)] };
  if (by === "weekday") return { ...filter, weekdays: [Number(key)] };
  const list = ({ outlet: "outlets", category: "categories", item: "items", orderType: "orderTypes", payment: "payments" } as const)[by as Split];
  const next = { ...filter, [list]: [key] };
  if (by === "item") delete next.categories;
  return next;
}

export type ChartProps = { manifest: SiteManifest; chart: Chart; data: ChartData; summarise: (filter: Filter) => Summary; ready: boolean; hint?: string; limit?: number; coloured?: Map<string, number>; onUse?: (from: number, to: number) => void; tall?: boolean };

function Picture({ manifest, chart, data, summarise, ready, hint, limit, coloured, onUse, tall }: ChartProps) {
  const [path, setPath] = useState<{ chart: Chart; label: string }[]>([]);
  const id = JSON.stringify(chart);
  const [owner, setOwner] = useState(id);
  if (owner !== id) {
    setOwner(id);
    setPath([]);
  }
  const steps = owner === id ? path : [];
  const now = steps.at(-1)?.chart ?? chart;
  const nowData = useMemo(() => (steps.length ? calculateChart(manifest, summarise, now) : data), [JSON.stringify(now), data, summarise]);

  if (calendarUnits[now.by] && (now.shape === "line" || (now.shape === "column" && nowData.series.length === 1))) return <TimeView manifest={manifest} chart={now} data={nowData} summarise={summarise} ready={ready} coloured={steps.length ? undefined : coloured} note={hint} onUse={onUse} tall={tall} />;

  const used = [chart.by, ...steps.map((step) => step.chart.by)];
  const next = ready && nowData.series.length === 1 && now.shape !== "table" && now.shape !== "number" && steps.length < deepest ? inside[now.by]?.find((by) => !used.includes(by)) : undefined;
  const open = (key: string) => {
    if (!next) return;
    const filter = narrow(now, key);
    const shape = next === "hour" || next === "weekday" ? "column" : now.shape === "donut" ? "donut" : "bar";
    const deeper = tidyChart(manifest, { measure: now.measure, by: next, shape, perDay: next === "weekday" && now.measure !== "average", filter });
    setPath([...steps, { chart: deeper, label: nameGroup(manifest, now, key) }]);
  };
  const verb = now.shape === "donut" ? "part" : now.shape === "column" ? "column" : "bar";
  return (
    <>
      {steps.length > 0 && (
        <nav class="trail" aria-label="Where you are in this chart">
          <button type="button" class="chip" onClick={() => setPath(steps.slice(0, -1))}>
            <Icon name="back" />
            Back
          </button>
          <p>
            <strong>{steps.map((step) => step.label).join(", ")}</strong> by {groupLabels[now.by].toLowerCase()}
          </p>
        </nav>
      )}
      {steps.length > 0 && !nowData.series.some((series) => series.total) ? <p class="note">There is nothing inside this one.</p> : <PlainChart key={steps.length} manifest={manifest} chart={now} data={nowData} hint={steps.length ? undefined : hint} limit={limit} coloured={steps.length ? undefined : coloured} onPick={next ? open : undefined} />}
      {next && <p class="note">Tap a {verb} to see {groupLabels[next].toLowerCase() === "time of day" ? "what time it sells" : next === "outlet" ? "which outlets" : next === "item" ? "which items" : next === "category" ? "what was bought" : "which days"}.</p>}
    </>
  );
}

export function ChartView(props: ChartProps & { expands?: boolean }) {
  const { expands, ...rest } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [large, setLarge] = useState(false);
  const canExpand = expands && props.chart.shape !== "number" && props.chart.shape !== "table";
  return (
    <div class="picture">
      <Picture {...rest} />
      {canExpand && (
        <>
          <button
            type="button"
            class="chip expand-chart"
            onClick={() => {
              setLarge(true);
              dialog.current!.showModal();
            }}
          >
            <Icon name="expand" />
            Expand
          </button>
          <dialog
            ref={dialog}
            class="large"
            aria-label={titleChart(props.manifest, props.chart)}
            onClose={() => setLarge(false)}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              if (event.target === event.currentTarget) event.currentTarget.close();
            }}
          >
            {large && (
              <div class="large-body">
                <div class="sheet-head">
                  <h2>{titleChart(props.manifest, props.chart)}</h2>
                  <button type="button" class="round" aria-label="Close" onClick={() => dialog.current!.close()}>
                    <Icon name="close" />
                  </button>
                </div>
                <div class="large-chart">
                  <p class="note">{describeChart(props.manifest, props.chart)}</p>
                  <Picture {...rest} onUse={undefined} limit={50} tall />
                </div>
              </div>
            )}
          </dialog>
        </>
      )}
    </div>
  );
}

export type Built = { chart: Chart; own: boolean };

const shapeOptions: Record<Shape, { label: string; icon: IconName }> = { line: { label: "Line", icon: "line" }, column: { label: "Columns", icon: "column" }, bar: { label: "Bars", icon: "bar" }, donut: { label: "Shares", icon: "donut" }, table: { label: "Table", icon: "table" }, number: { label: "Number", icon: "number" } };
const splitLabels: Record<Split, string> = { outlet: "Each outlet", category: "Each menu category", item: "Each chosen item", orderType: "Each order type", payment: "Each payment method" };

export function Explore({ manifest, engine, filter, built, onBuild, onUseFilter }: { manifest: SiteManifest; engine?: Engine; filter: Filter; built: Built; onBuild: (built: Built) => void; onUseFilter: (filter: Filter) => void }) {
  const chart = useMemo(() => tidyChart(manifest, built.own ? built.chart : { ...built.chart, filter }), [manifest, built, filter]);
  const data = useMemo(() => engine && calculateChart(manifest, engine.summarise, chart), [engine, manifest, chart]);
  const change = (next: Partial<Chart>) => {
    onBuild({ own: built.own, chart: tidyChart(manifest, { ...chart, ...next }) });
  };

  const months: { label: string; from: number; to: number }[] = [];
  for (let day = 0; day < manifest.days; day++) {
    const date = toDate(manifest.firstDay, day);
    const label = `${monthName(date)} ${date.getUTCFullYear()}`;
    if (months.at(-1)?.label === label) months.at(-1)!.to = day;
    else months.push({ label, from: day, to: day });
  }
  const splits = (Object.keys(splitLabels) as Split[]).filter((split) => {
    const size = splitValues(manifest, split, chart.filter).length;
    return split !== chart.by && size > 1 && size <= seriesLimit;
  });
  const setSplit = (value: string) => {
    if (value === "sides") return;
    if (value === "months") return change({ sides: undefined, split: undefined, periods: [months[7]!, months[8]!].map(({ from, to }) => ({ from, to })), by: ["week", "month"].includes(chart.by) ? "day" : chart.by, perDay: chart.by !== "day" && chart.measure !== "average" });
    change({ sides: undefined, periods: undefined, split: value ? (value as Split) : undefined });
  };

  const save = () => data && saveCsv("burger-town-chart.csv", [[groupLabels[chart.by], ...nameAllSeries(manifest, chart, data).map((name) => name || measureLabels[chart.measure])], ...data.keys.map((key, i) => [nameGroup(manifest, chart, key), ...data.series.map((series) => (series.values[i] === null ? "" : Math.round(series.values[i]! * 100) / 100))])]);
  const dates = chart.periods || chart.sides || chart.filter.from !== undefined ? "" : ", whole year";

  return (
    <section class="panel explore" id="explore">
      <h2>Build your own chart</h2>
      <p class="answer">Choose what to show and how to split it. Charts from Ask AI can be changed here too.</p>

      <div class="builder">
        <div class="builder-controls">
          <label class="field">
            <span>Show</span>
            <select value={chart.measure} onChange={(event) => change({ measure: event.currentTarget.value as Chart["measure"] })}>
              {Object.entries(measureLabels).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>For each</span>
            <select value={chart.by} onChange={(event) => change({ by: event.currentTarget.value as Chart["by"] })}>
              {Object.entries(groupLabels)
                .filter(([value]) => !comparesDates(chart) || (value !== "week" && value !== "month"))
                .map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label class="field">
            <span>Compare</span>
            <select value={chart.sides ? "sides" : chart.periods ? "months" : (chart.split ?? "")} onChange={(event) => setSplit(event.currentTarget.value)}>
              <option value="">Nothing</option>
              {chart.sides && <option value="sides">Chosen by Ask AI</option>}
              <option value="months">Dates</option>
              {splits.map((split) => (
                <option value={split} key={split}>
                  {splitLabels[split]}
                </option>
              ))}
            </select>
          </label>
          {chart.periods?.map((period, i) => {
            const at = months.findIndex((month) => month.from === period.from && month.to === period.to);
            return (
              <label class="field" key={i}>
                <span>{["First", "Second", "Third", "Fourth"][i]}</span>
                <select value={at} onChange={(event) => change({ periods: chart.periods!.map((entry, place) => (place === i ? { from: months[Number(event.currentTarget.value)]!.from, to: months[Number(event.currentTarget.value)]!.to } : entry)) })}>
                  {at < 0 && <option value={-1}>{namePeriod(manifest, period.from, period.to)}</option>}
                  {months.map((month, place) => (
                    <option value={place} key={month.from}>
                      {month.label}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
          {chart.measure !== "average" && (
            <label class="switch">
              <input type="checkbox" checked={chart.perDay} onChange={(event) => change({ perDay: event.currentTarget.checked })} />
              <i />
              Average per day
            </label>
          )}
        </div>
        <Toggle label="Chart type" value={chart.shape} options={shapesFor(chart).map((shape) => ({ value: shape, ...shapeOptions[shape] }))} onChange={(shape) => change({ shape })} />
        <div class="built">
          <h3>{titleChart(manifest, chart)}</h3>
          <p class="note">
            {describeChart(manifest, chart)}
            {dates}
          </p>
          {data ? (
            <>
              <p class="answer">{answerChart(manifest, chart, data)}</p>
              {data.keys.length > 0 && data.series.some((series) => series.total) && <ChartView manifest={manifest} chart={chart} data={data} summarise={engine!.summarise} ready expands />}
            </>
          ) : (
            <p class="answer">Getting the data ready.</p>
          )}
        </div>
        <div class="actions">
          <button type="button" class="secondary" disabled={!data?.keys.length} onClick={save}>
            <Icon name="download" />
            Save these numbers
          </button>
          {built.own && (
            <>
              {!chart.sides && (
                <button type="button" class="text-button" onClick={() => onUseFilter(chart.filter)}>
                  Use these filters for the whole page
                </button>
              )}
              <button type="button" class="text-button" onClick={() => onBuild({ own: false, chart: { ...chart, sides: undefined } })}>
                Follow the page's filters instead
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

type Reply =
  | { kind: "charts"; charts: Chart[]; why?: boolean }
  | { kind: "prices"; items: string[] }
  | { kind: "bill"; bill: number; rows?: TableRow[] }
  | { kind: "advice"; filter: Filter; findings?: Fact[] }
  | { kind: "about"; topic: string }
  | { kind: "cannot"; reason: string }
  | { kind: "failed" };
type Turn = { id: number; question: string; reply?: Reply; plain?: boolean };
type Assistant = { turns: Turn[]; open: boolean; busy: boolean; setOpen: (open: boolean) => void; ask: (question: string) => void; clear: () => void };

const memoryKey = "burger-town-conversation";
const memoryLimit = 8;
const keptTurns = 30;

const cannotSay: Record<string, { text: string; ideas: string[] }> = {
  no_data: { text: "The sales data does not hold that. It has orders, items, prices, outlets, times and payments, but nothing on profit, costs, customers, staff or the future.", ideas: ["How much did we sell last month?", "How many orders do we get a day?", "Are sales growing?"] },
  outside_dates: { text: "I only have sales from 17 June 2025 to 16 June 2026, and that falls outside those dates.", ideas: ["How did last month go?", "What was our best day?", "Sales by month"] },
  not_supported: { text: "I cannot work that out yet. I can count and compare by outlet, item, date, time, order type and payment.", ideas: ["Average bill by outlet", "What are the top items?", "Show bill 700002"] },
  not_on_menu: { text: "I could not find that on the menu.", ideas: ["Show me the menu", "What are the top items?", "Which desserts sell best?"] },
  unrelated: { text: "I can only help with Burger Town's sales.", ideas: ["What was our best day?", "Which outlet does best?", "What stands out?"] },
  unclear: { text: "I did not quite get that. Tell me what to count and, if you like, where and when.", ideas: ["How many burgers did we sell in July?", "Busiest time at Whitefield", "Koramangala against Indiranagar"] },
};
const starters = ["How many burgers did Koramangala sell on 26 July?", "Which outlet is doing best?", "Are weekends busier than weekdays?", "What stands out at MG Road?"];
const placeholders = ["How many burgers did Koramangala sell on 26 July?", "Which outlet sells the most wraps?", "Is delivery growing?", "Compare lunch and dinner at Whitefield", "What was our best day?"];

function readReply(manifest: SiteManifest, input: Record<string, unknown>): Reply {
  if (input.kind === "charts" && Array.isArray(input.charts) && input.charts.length) return { kind: "charts", charts: input.charts.map((chart) => readChart(manifest, chart)), ...(input.why === true && { why: true }) };
  if (input.kind === "prices" && Array.isArray(input.items)) return { kind: "prices", items: input.items.filter((name) => manifest.menu.some((entry) => entry.item === name)) };
  if (input.kind === "bill" && Number.isInteger(input.bill)) return { kind: "bill", bill: input.bill as number };
  if (input.kind === "advice") return { kind: "advice", filter: readFilter(manifest, input.filter ?? {}) };
  if (input.kind === "about") return { kind: "about", topic: String(input.topic) };
  if (input.kind === "cannot") return { kind: "cannot", reason: String(input.reason) };
  throw new Error("The reply is not valid");
}

export function useAssistant(manifest: SiteManifest, engine: Engine | undefined, filter: Filter, loadDetails: (engine: Engine) => Promise<void>): Assistant {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState<string[]>([]);
  const working = useRef(false);
  const session = useRef(0);
  const nextId = useRef(1);
  const busy = waiting.length > 0;

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(memoryKey) ?? "[]") as { question: string; reply: Record<string, unknown>; plain?: boolean }[];
      setTurns(saved.map((turn) => ({ id: nextId.current++, question: String(turn.question), reply: { ...readReply(manifest, turn.reply), ...(turn.reply.rows ? { rows: turn.reply.rows } : {}), ...(turn.reply.findings ? { findings: turn.reply.findings } : {}) } as Reply, plain: turn.plain })));
    } catch {
      sessionStorage.removeItem(memoryKey);
    }
  }, []);

  const remember = (list: Turn[]) => {
    try {
      sessionStorage.setItem(memoryKey, JSON.stringify(list.filter((turn) => turn.reply && turn.reply.kind !== "failed").map(({ question, reply, plain }) => ({ question, reply, plain }))));
    } catch {
      sessionStorage.removeItem(memoryKey);
    }
  };

  const complete = async (reply: Reply, ready: Engine): Promise<Reply> => {
    if (reply.kind === "advice") {
      const facts = readFacts(manifest, ready.summarise(reply.filter), reply.filter, readContext(ready.summarise, reply.filter));
      const ids = await fetchInsights(JSON.stringify(reply.filter)).then(
        (result) => result.ids,
        () => undefined,
      );
      const findings = pickFacts(facts, ids);
      return { ...reply, findings };
    }
    if (reply.kind === "bill") {
      await loadDetails(ready);
      ready.find({ search: String(reply.bill) });
      return { ...reply, rows: ready.rows(0, 12).filter((row) => row.bill === reply.bill) };
    }
    return reply;
  };

  useEffect(() => {
    const question = waiting[0];
    if (!question || !engine || working.current) return;
    working.current = true;
    const mine = session.current;
    const id = nextId.current++;
    const earlier = turns.filter((turn) => turn.reply && turn.reply.kind !== "failed");
    const history = earlier.slice(-memoryLimit).flatMap(({ question: asked, reply }) => (reply?.kind === "charts" ? [{ question: asked, charts: reply.charts }] : reply?.kind === "prices" ? [{ question: asked, charts: [], items: reply.items.length < manifest.menu.length ? reply.items : [] }] : []));
    setTurns((list) => [...list, { id, question }].slice(-keptTurns));
    const finish = (reply: Reply, plain = false) => {
      working.current = false;
      if (mine === session.current) {
        setTurns((list) => {
          const next = list.map((turn) => (turn.id === id ? { ...turn, reply, plain } : turn));
          remember(next);
          return next;
        });
        setWaiting((list) => list.slice(1));
      } else setWaiting((list) => [...list]);
    };
    askAi({ question, filter, history })
      .then((input) => readReply(manifest, input))
      .then((reply) => {
        if (reply.kind === "cannot" && reply.reason === "unclear") {
          const last = earlier.at(-1)?.reply;
          const guess = readPlainQuestion(manifest, question, last?.kind === "charts" ? last.charts[0] : undefined);
          if (guess) return { kind: "charts", charts: [guess] } satisfies Reply;
        }
        return complete(reply, engine);
      })
      .then(
        (reply) => finish(reply),
        () => {
          const bill = question.match(/\bbill\b\D{0,12}(\d{1,7})\b/i)?.[1];
          if (bill) return complete({ kind: "bill", bill: Number(bill) }, engine).then((reply) => finish(reply, false), () => finish({ kind: "failed" }));
          const named = findNames(manifest, question).items;
          if (named && /\b(price|cost|costs|how much is|how much are|rate)\b/i.test(question)) return finish({ kind: "prices", items: named });
          const last = earlier.at(-1)?.reply;
          const guess = readPlainQuestion(manifest, question, last?.kind === "charts" ? last.charts[0] : undefined);
          finish(guess ? { kind: "charts", charts: [guess] } : { kind: "failed" }, Boolean(guess));
        },
      );
  }, [waiting, engine]);

  return {
    turns,
    open,
    busy,
    setOpen,
    ask: (text) => {
      const question = text.trim().replace(/\s+/g, " ").slice(0, 300);
      setOpen(true);
      if (question) setWaiting((list) => [...list, question].slice(0, 5));
    },
    clear: () => {
      session.current++;
      sessionStorage.removeItem(memoryKey);
      setWaiting([]);
      setTurns([]);
    },
  };
}

export function AskBar({ onAsk, onOpen, count: asked }: { onAsk: (question: string) => void; onOpen: () => void; count: number }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [resting, setResting] = useState(true);
  useEffect(() => {
    if (!resting || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setAt((now) => (now + 1) % placeholders.length), 3500);
    return () => clearInterval(timer);
  }, [resting]);
  return (
    <form
      class="ask-bar"
      onSubmit={(event) => {
        event.preventDefault();
        onAsk(text);
        setText("");
      }}
    >
      <span class="ask-name">
        <SolidIcon name="ai" />
        Ask AI
      </span>
      <span class="ask-field">
        <input type="text" maxLength={300} enterkeyhint="send" autocomplete="off" aria-label="Ask AI about your sales" value={text} onFocus={() => setResting(false)} onBlur={() => setResting(true)} onInput={(event) => setText(event.currentTarget.value)} />
        {!text && (
          <span class="ask-hint" key={at} aria-hidden="true">
            {placeholders[at]}
          </span>
        )}
      </span>
      {asked > 0 && !text ? (
        <button type="button" class="ask-more" onClick={onOpen}>
          Open chat
        </button>
      ) : (
        <button type="submit" class="ask-send" aria-label="Ask">
          <Icon name="send" />
        </button>
      )}
    </form>
  );
}

function lead(text: string): [string, string] {
  const at = text.search(/(?<=[a-z0-9)%])\. (?=[A-Z₹0-9])/);
  return at < 0 ? [text, ""] : [text.slice(0, at + 1), text.slice(at + 2)];
}

function emphasise(chart: Chart, data: ChartData): Map<string, number> | undefined {
  if (data.series.length !== 1 || chart.shape === "table" || chart.shape === "number") return undefined;
  const focus = data.keys.filter((key) => chart.focus?.includes(key));
  if (focus.length) return new Map(focus.map((key) => [key, 0]));
  if (chart.shape === "donut" || chart.lead === "trend") return undefined;
  const known = data.keys.map((key, i) => ({ key, value: data.series[0]!.values[i] })).filter((entry): entry is { key: string; value: number } => typeof entry.value === "number");
  if (known.length < 3) return undefined;
  const ranked = [...known].sort((a, b) => b.value - a.value);
  const [top, last] = [ranked[0]!, ranked.at(-1)!];
  if (chart.shape === "line") return new Map([[top.key, 0], [last.key, 1]]);
  return new Map([[(chart.lead === "low" ? last : top).key, 0]]);
}

function ChartAnswer({ manifest, engine, chart, onEdit, onUseFilter }: { manifest: SiteManifest; engine: Engine; chart: Chart; onEdit: (chart: Chart) => void; onUseFilter: (filter: Filter) => void }) {
  const { data, story, storyData } = useMemo(() => {
    const own = calculateChart(manifest, engine.summarise, chart);
    const chosen = own.series.some((series) => series.total) ? chooseStory(manifest, chart) : undefined;
    const surroundings = chosen && calculateChart(manifest, engine.summarise, chosen.chart);
    const useful = surroundings && surroundings.keys.length > 1 && [...chosen.coloured.keys()].every((key) => surroundings.keys.includes(key));
    return { data: own, story: useful ? chosen : undefined, storyData: useful ? surroundings : undefined };
  }, [manifest, engine, chart]);
  const [first, rest] = lead(answerChart(manifest, chart, data));
  const drawn = data.series.some((series) => series.total) && !(chart.shape === "number" && data.series.length === 1);
  const onUseDates = (from: number, to: number) => {
    const { from: _from, to: _to, ...rest } = chart.filter;
    onUseFilter(readFilter(manifest, { ...rest, from, to }));
  };
  const sideNames = story && !storyData!.series[1] && chart.shape === "number" && data.series.length > 1 ? nameAllSeries(manifest, chart, data) : [];
  return (
    <div class="chart-answer">
      <p class="lead">{first}</p>
      {rest && <p>{rest}</p>}
      {story && storyData ? (
        <>
          {sideNames.length > 1 && story.chart.shape !== "donut" && new Set(story.coloured.values()).size > 1 && (
            <ul class="legend">
              {sideNames.map((name, i) => (
                <li key={name}>
                  <i style={{ background: palette[i] }} />
                  {name}
                </li>
              ))}
            </ul>
          )}
          <ChartView manifest={manifest} chart={story.chart} data={storyData} coloured={story.coloured} hint={story.caption} limit={12} summarise={engine.summarise} ready expands onUse={onUseDates} />
        </>
      ) : (
        drawn && <ChartView manifest={manifest} chart={chart} data={data} limit={6} coloured={emphasise(chart, data)} summarise={engine.summarise} ready expands onUse={onUseDates} />
      )}
      {story && (story.chart.shape === "bar" || story.chart.shape === "donut") && <p class="note">{story.caption}</p>}
      <p class="note">
        Counted: {titleChart(manifest, { ...chart, sides: undefined, split: undefined, periods: undefined }).toLowerCase()}, {describeChart(manifest, chart).replace(/^Everything/, "everything")}
      </p>
      <div class="answer-actions">
        <button type="button" class="chip" onClick={() => onEdit(chart)}>
          Change this chart
        </button>
        {!chart.sides && Object.keys(chart.filter).length > 0 && (
          <button type="button" class="chip" onClick={() => onUseFilter(chart.filter)}>
            Show this on the page
          </button>
        )}
      </div>
    </div>
  );
}

function AnswerBody({ manifest, engine, turn, onEdit, onUseFilter, onRetry }: { manifest: SiteManifest; engine: Engine; turn: Turn; onEdit: (chart: Chart) => void; onUseFilter: (filter: Filter) => void; onRetry: () => void }) {
  const reply = turn.reply!;
  if (reply.kind === "charts")
    return (
      <>
        {reply.charts.map((chart, i) => (
          <ChartAnswer key={i} manifest={manifest} engine={engine} chart={chart} onEdit={onEdit} onUseFilter={onUseFilter} />
        ))}
        {reply.why && <p class="aside">The sales data shows what happened, not why. Check what was different then, such as weather, offers or staffing.</p>}
        {turn.plain && <p class="note">The AI was not reachable, so this was answered by simple word matching. Check that it counted what you meant.</p>}
      </>
    );
  if (reply.kind === "prices") {
    const items = manifest.menu.filter((entry) => reply.items.includes(entry.item)).sort((a, b) => a.price - b.price);
    const [cheapest, dearest] = [items[0], items.at(-1)];
    if (!cheapest || !dearest) return <p class="lead">{cannotSay.not_on_menu!.text}</p>;
    if (items.length === 1) return <p class="lead">{cheapest.price ? `${cheapest.item} costs ${rupees(cheapest.price)}.` : `${cheapest.item} is free.`}</p>;
    return (
      <>
        <p class="lead">
          {items.length} items, from {cheapest.price ? rupees(cheapest.price) : "free"} to {rupees(dearest.price)}.
        </p>
        <p>
          {cheapest.item} is the cheapest and {dearest.item} costs the most.
        </p>
        <ul class="price-list">
          {items.map((entry) => (
            <li key={entry.item}>
              <span>{entry.item}</span>
              <strong>{entry.price ? rupees(entry.price) : "Free"}</strong>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (reply.kind === "bill") {
    const rows = reply.rows ?? [];
    if (!rows.length)
      return (
        <p class="lead">
          There is no bill {reply.bill}. Bill numbers run from {manifest.firstBill} to {manifest.firstBill + manifest.orders - 1}.
        </p>
      );
    const first = rows[0]!;
    return (
      <>
        <p class="lead">
          Bill {reply.bill} came to {rupees(rows.reduce((sum, row) => sum + row.revenue, 0))}.
        </p>
        <p>
          {first.orderType} at {first.outlet} on {longDate(new Date(first.time))}, paid by {nameOf(first.payment).toLowerCase()}.
        </p>
        <ul class="price-list">
          {rows.map((row) => (
            <li key={row.item}>
              <span>
                {count(row.quantity)} × {row.item}
              </span>
              <strong>{rupees(row.revenue)}</strong>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (reply.kind === "advice") {
    const findings = reply.findings ?? [];
    if (!findings.length) return <p class="lead">There are too few orders there to pick out a pattern. Try more dates or outlets.</p>;
    return (
      <>
        <p class="lead">Here is what the numbers show for {describeChart(manifest, { measure: "sales", by: "day", shape: "number", perDay: false, filter: reply.filter }).replace(/^Everything/, "everything")}.</p>
        <FactList facts={findings} />
      </>
    );
  }
  if (reply.kind === "about") {
    const text: Record<string, string> = {
      hello: "Hello! Ask me anything about Burger Town's sales, in your own words.",
      thanks: "You're welcome. Ask me something else whenever you like.",
      dates: `I have every order from ${longDate(toDate(manifest.firstDay, 0))} to ${longDate(toDate(manifest.firstDay, manifest.days - 1))}.`,
      outlets: `There are ${manifest.outlets.length} outlets: ${manifest.outlets.join(", ")}.`,
      help: "I can count, compare and chart your sales by outlet, item, date, time, order type and payment. I remember what we talked about, so you can say things like “compare that with Whitefield”.",
    };
    return <p class="lead">{text[reply.topic] ?? text.help}</p>;
  }
  if (reply.kind === "cannot") return <p class="lead">{(cannotSay[reply.reason] ?? cannotSay.unclear!).text}</p>;
  return (
    <>
      <p class="lead">I could not reach the AI just now.</p>
      <p>Simple questions still work, such as “sales in July at Whitefield”.</p>
      <div class="answer-actions">
        <button type="button" class="chip" onClick={onRetry}>
          Try again
        </button>
      </div>
    </>
  );
}

function ideasFor(manifest: SiteManifest, turn: Turn | undefined): string[] {
  const reply = turn?.reply;
  if (!turn) return starters;
  if (!reply) return [];
  if (reply.kind === "charts") return suggestNext(manifest, reply.charts[0]!);
  if (reply.kind === "prices") return reply.items.length === 1 ? ["How many did we sell?", "Which outlet sells the most?"] : ["Which of these sells best?", "What are the top items?"];
  if (reply.kind === "advice") return ["Which outlet does best?", "What time is busiest?", "What are the top items?"];
  if (reply.kind === "cannot") return (cannotSay[reply.reason] ?? cannotSay.unclear!).ideas;
  if (reply.kind === "bill") return ["What is the average bill?", "What are the top items?"];
  return starters.slice(0, 3);
}

export function Chat({ manifest, engine, assistant, onEdit, onUseFilter }: { manifest: SiteManifest; engine?: Engine; assistant: Assistant; onEdit: (chart: Chart) => void; onUseFilter: (filter: Filter) => void }) {
  const { turns, open, busy, setOpen, ask, clear } = assistant;
  const [text, setText] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);
  const newest = turns.at(-1);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    if (matchMedia("(hover: hover)").matches || !turns.length) field.current?.focus({ preventScroll: true });
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    addEventListener("keydown", close);
    return () => {
      removeEventListener("keydown", close);
      if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open || !newest) return;
    const box = thread.current!;
    const last = box.querySelector<HTMLElement>(".turn:last-of-type");
    if (last) box.scrollTo({ top: last.offsetTop - 12, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [open, newest?.id, Boolean(newest?.reply)]);

  const ideas = (
    <div class="ideas">
      {ideasFor(manifest, newest).map((idea) => (
        <button type="button" class="chip" key={idea} onClick={() => ask(idea)}>
          {idea}
        </button>
      ))}
    </div>
  );

  return (
    <aside class="chat" data-open={open} inert={!open} aria-label="Ask AI">
      <div class="sheet-head">
        <h2>
          <SolidIcon name="ai" />
          Ask AI
        </h2>
        <span>
          {turns.length > 0 && (
            <button type="button" class="text-button" onClick={clear}>
              Start again
            </button>
          )}
          <button type="button" class="round" aria-label="Close" onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        </span>
      </div>
      <div class="thread" ref={thread} aria-live="polite">
        {turns.length === 0 && (
          <div class="welcome">
            <p class="lead">What would you like to know?</p>
            <p>Ask the way you would ask a person. I remember the conversation, so you can follow up with “and in August?” or “compare that with Whitefield”.</p>
          </div>
        )}
        {turns.map((turn) => (
          <article class="turn" key={turn.id}>
            <p class="question">{turn.question}</p>
            {turn.reply && engine ? (
              <div class="reply">
                <AnswerBody manifest={manifest} engine={engine} turn={turn} onEdit={onEdit} onUseFilter={onUseFilter} onRetry={() => ask(turn.question)} />
                {turn === newest && !busy && ideas}
              </div>
            ) : (
              <p class="thinking" role="status">
                Working it out
                <i />
                <i />
                <i />
              </p>
            )}
          </article>
        ))}
        {!newest && ideas}
      </div>
      <form
        class="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          ask(text);
          setText("");
        }}
      >
        <input ref={field} type="text" maxLength={300} enterkeyhint="send" autocomplete="off" aria-label="Your question" placeholder={turns.length ? "Ask a follow-up" : "Type your question"} value={text} onInput={(event) => setText(event.currentTarget.value)} />
        <button type="submit" class="ask-send" aria-label="Send" disabled={!text.trim()}>
          <Icon name="send" />
        </button>
      </form>
    </aside>
  );
}

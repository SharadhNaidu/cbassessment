import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { calculateChart, countDays, readChart, readFilter, tidyChart, type Chart, type Engine, type Filter, type Summary } from "../../engine/client.ts";
import { BarChart } from "./components/BarChart.tsx";
import { changeFilter, chooseFood, Filters, Icon, readFood, toggleName, Toggle, type Facets, SolidIcon } from "./components/Filters.tsx";
import { HourChart } from "./components/HourChart.tsx";
import { AskBar, ChartView, Chat, Explore, Highlights, palette, useAssistant, type Built } from "./components/Insights.tsx";
import { OrdersTable } from "./components/OrdersTable.tsx";
import { ShareChart } from "./components/ShareChart.tsx";
import { loadDetails, loadEngine, type FirstView } from "./data.ts";
import { dailyLimit, readDrivers } from "./drivers.ts";
import { count, dateRange, hourName, hourRange, percent, rate, rupees, shortRupees, toDate, weekdays } from "./format.ts";
import { busiestWindow, describeFood, describeHours, describeSelection, describeWeekdays, nameOf, readFacts, tellFood, tellHours, tellMix, tellOutlets, tellShare, tellSmall, tellTrend, tellWeekdays } from "./story.ts";

const mapOf = <Key,>(groups: { key: Key; orders: number }[]) => new Map(groups.map((group) => [group.key, group.orders]));
const without = (filter: Filter, ...keys: (keyof Filter)[]) => keys.reduce((rest, key) => changeFilter(rest, key, undefined), filter);
const firstChart: Chart = { measure: "orders", by: "hour", split: "orderType", shape: "line", perDay: true, filter: {} };
const messageTime = 7000;
const nothing: Filter = {};

export function App({ manifest, summary: firstSummary }: FirstView) {
  const [wanted, setFilter] = useState<Filter>({});
  const [engine, setEngine] = useState<Engine>();
  const [failed, setFailed] = useState(false);
  const filter = failed ? nothing : wanted;
  const [attempt, setAttempt] = useState(0);
  const [before, setBefore] = useState<Filter>();
  const [built, setBuilt] = useState<Built>({ chart: firstChart, own: false });
  const [trend, setTrend] = useState<"sales" | "orders" | "average">("sales");
  const [outletBy, setOutletBy] = useState<"sales" | "orders" | "average">("sales");
  const [when, setWhen] = useState<"hour" | "weekday">("hour");
  const [foodBy, setFoodBy] = useState<"item" | "category">("item");
  const [foodUnit, setFoodUnit] = useState<"money" | "number">("money");
  const [mix, setMix] = useState<"order" | "pay">("order");
  const [restored, setRestored] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const { firstDay, days } = manifest;

  useEffect(() => {
    setFailed(false);
    loadEngine(manifest).then(setEngine, (error: unknown) => {
      console.error(error);
      setFailed(true);
    });
  }, [attempt]);

  useEffect(() => {
    try {
      const saved = JSON.parse(decodeURIComponent(location.hash.slice(1)) || "{}") as { filter?: unknown; chart?: unknown; own?: unknown };
      if (saved.filter) setFilter(readFilter(manifest, saved.filter));
      if (saved.chart) setBuilt({ chart: readChart(manifest, saved.chart), own: saved.own === true });
    } catch {
      history.replaceState(null, "", location.pathname);
    }
    setRestored(true);
  }, []);

  useEffect(() => {
    if (!restored || failed) return;
    const changed = built.own || built.chart !== firstChart;
    const state = { ...(Object.keys(filter).length && { filter }), ...(changed && { chart: built.chart, own: built.own }) };
    history.replaceState(null, "", Object.keys(state).length ? `#${encodeURIComponent(JSON.stringify(state))}` : location.pathname);
  }, [filter, built, restored]);

  useEffect(() => {
    if (!before) return;
    const timer = setTimeout(() => setBefore(undefined), messageTime);
    return () => clearTimeout(timer);
  }, [before, filter]);

  const apply = (next: Filter) => {
    if (failed || JSON.stringify(next) === JSON.stringify(filter)) return;
    setBefore(filter);
    setFilter(next);
  };

  const assistant = useAssistant(manifest, engine, filter, (ready) => loadDetails(ready, manifest));

  const view = useMemo(() => {
    const read = (part: Filter): Summary => (engine ? engine.summarise(part) : firstSummary);
    const active = engine ? filter : {};
    const summary = read(active);
    const dates: Filter = active.from === undefined ? {} : { from: active.from, to: active.to };
    const everything = read(dates);
    const outlets = read(without(active, "outlets"));
    const food = read(without(active, "items", "categories"));
    const orderTypes = read(without(active, "orderTypes"));
    const payments = read(without(active, "payments"));
    const hours = read(without(active, "hours"));
    const facets: Facets = { outlets: mapOf(outlets.outlets), orderTypes: mapOf(orderTypes.orderTypes), payments: mapOf(payments.payments), categories: mapOf(food.categories), items: mapOf(food.items), hours: mapOf(hours.hours) };
    const length = active.from === undefined ? days : active.to! - active.from + 1;
    const open = countDays(manifest, active);
    const previous = engine && active.from !== undefined && active.from >= length ? engine.summarise({ ...active, from: active.from - length, to: active.from - 1 }).totals : undefined;
    return { filter: active, summary, everything, outlets, food, orderTypes, payments, hours, facets, length, open, previous };
  }, [engine, filter]);

  const { summary, length } = view;
  const { totals } = summary;
  const active = view.filter;
  const drivers = readDrivers(summary, active, firstDay, days);
  const facts = useMemo(() => readFacts(manifest, summary, active, { everything: view.everything, allOutlets: view.outlets }), [view]);
  const chosen = Object.keys(filter).length > 0;
  const waiting = chosen && !engine && !failed;
  const range = dateRange(toDate(firstDay, active.from ?? 0), toDate(firstDay, active.to ?? days - 1));
  const filterCount = (["outlets", "orderTypes", "payments", "hours", "weekdays", "from"] as const).filter((key) => filter[key] !== undefined).length + (filter.items || filter.categories ? 1 : 0);

  const chips: { label: string; next: Filter }[] = [];
  if (filter.from !== undefined) chips.push({ label: dateRange(toDate(firstDay, filter.from), toDate(firstDay, filter.to!)), next: without(filter, "from", "to") });
  for (const name of filter.outlets ?? []) chips.push({ label: name, next: changeFilter(filter, "outlets", toggleName(manifest.outlets, filter.outlets, name)) });
  if (filter.items || filter.categories) chips.push({ label: describeFood(manifest, filter)!, next: without(filter, "items", "categories") });
  if (filter.weekdays) chips.push({ label: describeWeekdays(filter.weekdays).replace(/^w/, "W"), next: without(filter, "weekdays") });
  if (filter.hours) chips.push({ label: describeHours(filter.hours), next: without(filter, "hours") });
  for (const name of filter.orderTypes ?? []) chips.push({ label: name, next: changeFilter(filter, "orderTypes", toggleName(manifest.orderTypes, filter.orderTypes, name)) });
  for (const name of filter.payments ?? []) chips.push({ label: nameOf(name), next: changeFilter(filter, "payments", toggleName(manifest.payments, filter.payments, name)) });

  const trendChart = tidyChart(manifest, { measure: trend, by: length > dailyLimit ? "week" : "day", shape: "line", perDay: length > dailyLimit, filter: active });
  const trendData = calculateChart(manifest, () => summary, trendChart);
  const outletRows = [...view.outlets.outlets]
    .map((outlet) => ({ ...outlet, value: outletBy === "sales" ? outlet.revenue : outletBy === "orders" ? outlet.orders : outlet.revenue / outlet.orders }))
    .sort((a, b) => b.value - a.value);
  const lunchAndDinner = busiestWindow(view.hours.hours);
  const lit = active.hours ?? (lunchAndDinner ? [lunchAndDinner.from, lunchAndDinner.from + 1, lunchAndDinner.from + 2] : []);
  const hourTotal = view.hours.totals.orders || 1;
  const hourKeys = Array.from({ length: 13 }, (_, i) => 11 + i);
  const weekdayData = calculateChart(manifest, () => summary, { measure: "orders", by: "weekday", shape: "column", perDay: true, filter: active });
  const weekdayValues = weekdays.map((_, day) => weekdayData.series[0]!.values[weekdayData.keys.indexOf(String(day))] ?? null);
  const food = foodBy === "item" ? view.food.items : view.food.categories;
  const foodRows = [...food].sort((a, b) => (foodUnit === "money" ? b.revenue - a.revenue : b.units - a.units));
  const foodChosen = readFood(manifest, active);
  const mixKey = mix === "order" ? "orderTypes" : "payments";
  const mixGroups = mix === "order" ? view.orderTypes.orderTypes : view.payments.payments;
  const smallNote = tellSmall(totals.orders);
  const difference = (now: number, then: number) => (then ? now / then - 1 : undefined);

  const figures = [
    { label: "Orders", value: count(totals.orders), change: view.previous && difference(totals.orders, view.previous.orders) },
    { label: active.items || active.categories ? "Spent on this per order" : "Average bill", value: totals.orders ? rupees(totals.revenue / totals.orders) : "None", change: view.previous?.orders && totals.orders ? difference(totals.revenue / totals.orders, view.previous.revenue / view.previous.orders) : undefined },
    { label: "Sales a day", value: shortRupees(drivers.salesPerDay), change: view.previous && difference(totals.revenue, view.previous.revenue) },
    { label: "Items sold", value: count(totals.units), change: view.previous && difference(totals.units, view.previous.units) },
    { label: "Total records", value: count(totals.records), change: undefined },
  ];
  const pickFood = (key: string) => {
    const names = foodBy === "item" ? [key] : manifest.menu.filter((entry) => entry.category === key).map((entry) => entry.item);
    const now = foodChosen ?? [];
    const on = names.every((name) => now.includes(name));
    apply(chooseFood(manifest, filter, on ? now.filter((name) => !names.includes(name)) : [...new Set([...now, ...names])]));
  };
  const pickList = (key: "outlets" | "orderTypes" | "payments") => (name: string) => apply(changeFilter(filter, key, toggleName(manifest[key], filter[key], name)));
  const panelProps = { manifest, facets: view.facets, filter, onChange: apply };

  return (
    <div class="page" data-waiting={waiting}>
      <a class="skip" href="#answers">
        Skip to the answers
      </a>
      <header class="top">
        <h1>Burger Town sales</h1>
        <AskBar onAsk={assistant.ask} onOpen={() => assistant.setOpen(true)} count={assistant.turns.length} />
      </header>

      <aside class="side" aria-label="Filters">
        <Filters {...panelProps} group="side" />
      </aside>

      <main id="answers">
        <div class="looking">
          <p>
            <span>You are looking at</span> <strong>{describeSelection(manifest, filter, true)}</strong>
          </p>
          {chips.length > 0 && (
            <div class="chips">
              {chips.map((chip) => (
                <button type="button" class="chip removable" key={chip.label} aria-label={`Remove ${chip.label}`} onClick={() => apply(chip.next)}>
                  {chip.label}
                  <Icon name="close" />
                </button>
              ))}
              <button type="button" class="text-button" onClick={() => apply({})}>
                Clear all
              </button>
            </div>
          )}
        </div>

        {failed && (
          <p class="panel message" role="alert">
            The full data could not load, so filters are off for now. Check your connection.{" "}
            <button type="button" class="text-button" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </p>
        )}

        {totals.orders === 0 ? (
          <section class="panel empty">
            <h2>No orders match all of these together</h2>
            <p class="answer">Remove one of the choices above, or start again.</p>
            <button type="button" class="primary" onClick={() => apply({})}>
              Show everything
            </button>
          </section>
        ) : (
          <>
            <section class="hero">
              <p class="hero-range">Total sales, {range}</p>
              <p class="total">{shortRupees(totals.revenue)}</p>
              {chosen && view.everything.totals.revenue > totals.revenue ? (
                <div class="part">
                  <p>{tellShare(totals.revenue, view.everything.totals.revenue, active)}</p>
                  <span class="part-track">
                    <i style={{ transform: `translateX(${(totals.revenue / view.everything.totals.revenue) * 100 - 100}%)` }} />
                  </span>
                </div>
              ) : (
                <p class="part">
                  From {count(totals.orders)} orders at {summary.outlets.length} {summary.outlets.length === 1 ? "outlet" : "outlets"}.
                </p>
              )}
              <dl>
                {figures.map((figure) => (
                  <div key={figure.label}>
                    <dt>{figure.label}</dt>
                    <dd>{figure.value}</dd>
                    {figure.change !== undefined && <dd class="change">{Math.abs(figure.change) < 0.005 ? "Same as before" : `${percent(Math.abs(figure.change))} ${figure.change > 0 ? "more" : "less"}`}</dd>}
                  </div>
                ))}
              </dl>
              {view.previous && <p class="hero-note">Compared with the {length === 1 ? "day" : `${length} days`} before.</p>}
              {smallNote && <p class="hero-note">{smallNote}</p>}
            </section>

            <Highlights facts={facts} filter={active} ready={engine !== undefined} />

            <section class="panel trend">
              <div class="panel-head">
                <h2>Are sales going up or down?</h2>
                <Toggle label="Show" value={trend} onChange={setTrend} options={[{ value: "sales", label: "Sales" }, { value: "orders", label: "Orders" }, { value: "average", label: "Average bill" }]} />
              </div>
              <p class="answer">{tellTrend(drivers)}</p>
              <ChartView
                manifest={manifest}
                chart={trendChart}
                data={trendData}
                summarise={engine?.summarise ?? (() => summary)}
                ready={engine !== undefined}
                onUse={(from, to) => apply(readFilter(manifest, { ...filter, from, to }))}
              />
            </section>

            <section class="panel half">
              <div class="panel-head">
                <h2>{filter.outlets?.length === 1 ? `How does ${filter.outlets[0]} compare?` : "Which outlet sells the most?"}</h2>
                <Toggle label="Compare outlets by" value={outletBy} onChange={setOutletBy} options={[{ value: "sales", label: "Sales" }, { value: "orders", label: "Orders" }, { value: "average", label: "Average bill" }]} />
              </div>
              <p class="answer">{tellOutlets(view.outlets.outlets, active, view.open)}</p>
              <BarChart
                colors={palette}
                chosen={filter.outlets}
                onPick={pickList("outlets")}
                action="Tap to look at this outlet"
                bars={outletRows.map((outlet) => ({ key: outlet.key, label: outlet.key, values: [outlet.value], texts: [outletBy === "sales" ? shortRupees(outlet.value) : outletBy === "orders" ? count(outlet.value) : rupees(outlet.value)], muted: filter.outlets ? !filter.outlets.includes(outlet.key) : false }))}
              />
              <p class="hint">Tap an outlet to see only that one.</p>
            </section>

            <section class="panel half">
              <div class="panel-head">
                <h2>When do people order?</h2>
                <Toggle label="Show" value={when} onChange={setWhen} options={[{ value: "hour", label: "Time of day" }, { value: "weekday", label: "Day of the week" }]} />
              </div>
              <p class="answer">{when === "hour" ? tellHours(view.hours.hours, active, view.everything.hours) : tellWeekdays(weekdayValues)}</p>
              {when === "hour" ? (
                <HourChart
                  colors={palette}
                  chosen={filter.hours?.map(String)}
                  hint="Tap an hour to see only that time."
                  onPick={(key) => {
                    const hour = Number(key);
                    const next = filter.hours?.includes(hour) ? filter.hours.filter((entry) => entry !== hour) : [...(filter.hours ?? []), hour].sort((a, b) => a - b);
                    apply(changeFilter(filter, "hours", next.length ? next : undefined));
                  }}
                  columns={hourKeys.map((hour) => {
                    const orders = view.facets.hours.get(hour) ?? 0;
                    return { key: String(hour), label: hourRange(hour, hour + 1), short: hourName(hour).split(" ")[0]!, values: [orders], texts: [`${count(orders)} orders, ${percent(orders / hourTotal)}`], lit: lit.includes(hour) };
                  })}
                />
              ) : (
                <HourChart colors={palette} hint="Average orders on each day of the week." columns={weekdays.map((name, day) => ({ key: name, label: name, short: name.slice(0, 3), values: [weekdayValues[day]!], texts: [weekdayValues[day] === null ? "Not in these dates" : `about ${rate(weekdayValues[day]!)} orders`] }))} />
              )}
            </section>

            <section class="panel half">
              <div class="panel-head">
                <h2>What do people buy?</h2>
                <div class="toggles">
                  <Toggle label="Group by" value={foodBy} onChange={setFoodBy} options={[{ value: "item", label: "Items" }, { value: "category", label: "Categories" }]} />
                  <Toggle label="Measure" value={foodUnit} onChange={setFoodUnit} options={[{ value: "money", label: "Money" }, { value: "number", label: "Number sold" }]} />
                </div>
              </div>
              <p class="answer">{tellFood(view.food.items, foodUnit === "money")}</p>
              <BarChart
                colors={palette}
                limit={7}
                chosen={foodBy === "item" ? foodChosen : filter.categories}
                onPick={pickFood}
                action="Tap to look at this"
                bars={foodRows.map((entry) => {
                  const picked = !foodChosen || (foodBy === "item" ? foodChosen.includes(entry.key) : manifest.menu.some((item) => item.category === entry.key && foodChosen.includes(item.item)));
                  return { key: entry.key, label: entry.key, values: [foodUnit === "money" ? entry.revenue : entry.units], texts: [foodUnit === "money" ? shortRupees(entry.revenue) : count(entry.units)], muted: !picked };
                })}
              />
            </section>

            <section class="panel half">
              <div class="panel-head">
                <h2>{mix === "order" ? "How do people order?" : "How do people pay?"}</h2>
                <Toggle label="Show" value={mix} onChange={setMix} options={[{ value: "order", label: "Order type" }, { value: "pay", label: "Payment" }]} />
              </div>
              <p class="answer">{tellMix(mixGroups, mix)}</p>
              <ShareChart
                key={mix}
                chosen={filter[mixKey]}
                onPick={pickList(mixKey)}
                action="Tap to look at only this"
                slices={manifest[mixKey]
                  .map((name, i) => {
                  const orders = view.facets[mixKey].get(name) ?? 0;
                  return { key: name, label: nameOf(name), value: orders, text: `${count(orders)} orders`, color: palette[i]! };
                  })
                  .sort((a, b) => b.value - a.value)}
              />
            </section>
          </>
        )}

        <Explore manifest={manifest} engine={engine} filter={active} built={built} onBuild={setBuilt} onUseFilter={apply} />
        <OrdersTable engine={engine} filter={active} loadDetails={(ready) => loadDetails(ready, manifest)} />
        <footer>
          <p>Every order from {dateRange(toDate(firstDay, 0), toDate(firstDay, days - 1))}. Prices are taken to be in rupees.</p>
        </footer>
      </main>

      <nav class="dock" aria-label="Quick actions">
        <button type="button" popovertarget="filter-sheet">
          <Icon name="filters" />
          Filter{filterCount > 0 && <b>{filterCount}</b>}
        </button>
        <button type="button" class="dock-ask" onClick={() => assistant.setOpen(true)}>
          <SolidIcon name="ai" />
          Ask AI
        </button>
      </nav>

      <div class="sheet" id="filter-sheet" popover="auto" role="dialog" aria-label="Filters" ref={sheet}>
        <div class="sheet-head">
          <h2>Choose what to look at</h2>
          <button type="button" class="round" aria-label="Close" popovertarget="filter-sheet" popovertargetaction="hide">
            <Icon name="close" />
          </button>
        </div>
        <div class="sheet-body">
          <Filters {...panelProps} group="sheet" />
        </div>
        <div class="sheet-foot">
          {filterCount > 0 && (
            <button type="button" class="text-button" onClick={() => apply({})}>
              Clear all
            </button>
          )}
          <button type="button" class="primary" popovertarget="filter-sheet" popovertargetaction="hide">
            {totals.orders ? `See ${count(totals.orders)} orders` : "No orders match"}
          </button>
        </div>
      </div>

      <Chat
        manifest={manifest}
        engine={engine}
        assistant={assistant}
        onEdit={(chart) => {
          setBuilt({ chart, own: true });
          assistant.setOpen(false);
          requestAnimationFrame(() => document.getElementById("explore")?.scrollIntoView());
        }}
        onUseFilter={(next) => {
          apply(next);
          if (matchMedia("(max-width: 999px)").matches) assistant.setOpen(false);
          scrollTo({ top: 0 });
        }}
      />

      <div class="toast" role="status" data-open={before !== undefined}>
        {before !== undefined && (
          <>
            <p>
              {waiting ? "Getting the data ready." : totals.orders === 0 ? "No orders match this." : chosen ? `Now showing ${describeSelection(manifest, filter, true).replace(/^Everything/, "everything")}: ${shortRupees(totals.revenue)}` : "Showing everything again."}
            </p>
            <button
              type="button"
              onClick={() => {
                setFilter(before);
                setBefore(undefined);
              }}
            >
              Undo
            </button>
          </>
        )}
      </div>
    </div>
  );
}

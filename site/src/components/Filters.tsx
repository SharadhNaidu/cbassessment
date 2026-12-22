import { useState } from "preact/hooks";
import type { Filter } from "../../../engine/client.ts";
import type { SiteManifest } from "../data.ts";
import { count, dateRange, hourName, monthName, toDate, toDay, toIso } from "../format.ts";
import { nameOf } from "../story.ts";

export type Facets = { outlets: Map<string, number>; orderTypes: Map<string, number>; payments: Map<string, number>; categories: Map<string, number>; items: Map<string, number>; hours: Map<number, number> };
type Props = { manifest: SiteManifest; facets: Facets; filter: Filter; onChange: (filter: Filter) => void; group: string };

const icons = {
  open: "M5.5 8 10 12.5 14.5 8",
  check: "M4.5 10.5 8.5 14.5 15.5 6",
  close: "M5.5 5.5l9 9M14.5 5.5l-9 9",
  filters: "M3 6.5h8M15 6.5h2M3 13.5h2M9 13.5h8M13 4.5v4M7 11.5v4",
  send: "M10 16V4.5M5 9.5l5-5 5 5",
  plus: "M10 4.5v11M4.5 10h11",
  minus: "M4.5 10h11",
  expand: "M12 3.5h4.5V8M8 16.5H3.5V12M16.5 3.5 11.5 8.5M3.5 16.5l5-5",
  back: "M12.5 5.5 8 10l4.5 4.5",
  search: "M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM12.6 12.6 17 17",
  download: "M10 3v10M6 9.5l4 4 4-4M4 16.5h12",
  line: "M3 14l4.5-5 3.5 3L17 5",
  column: "M4.5 16.5v-6M10 16.5v-12M15.5 16.5v-8",
  bar: "M3.5 5h12M3.5 10h8M3.5 15h5",
  donut: "M10 3.5a6.5 6.5 0 1 0 6.5 6.5H10z",
  number: "M7.5 3.5 6 16.5M14 3.5l-1.5 13M3.5 7.5h13.5M3 12.5h13.5",
  table: "M3.5 4.5h13v11h-13zM3.5 8.5h13M8.5 8.5v7",
};

const solidIcons = {
  ai: "M19 8.3q-.125 0-.262-.075Q18.6 8.15 18.55 8l-.8-1.75-1.75-.8q-.15-.05-.225-.188Q15.7 5.125 15.7 5t.075-.263Q15.85 4.6 16 4.55l1.75-.8.8-1.75q.05-.15.188-.225.137-.075.262-.075t.263.075q.137.075.187.225l.8 1.75 1.75.8q.15.05.225.187.075.138.075.263t-.075.262Q22.15 5.4 22 5.45l-1.75.8-.8 1.75q-.05.15-.187.225-.138.075-.263.075Zm0 14q-.125 0-.262-.075-.138-.075-.188-.225l-.8-1.75-1.75-.8q-.15-.05-.225-.188-.075-.137-.075-.262t.075-.262q.075-.138.225-.188l1.75-.8.8-1.75q.05-.15.188-.225.137-.075.262-.075t.263.075q.137.075.187.225l.8 1.75 1.75.8q.15.05.225.188.075.137.075.262t-.075.262q-.075.138-.225.188l-1.75.8-.8 1.75q-.05.15-.187.225-.138.075-.263.075ZM9 18.575q-.275 0-.525-.15T8.1 18l-1.6-3.5L3 12.9q-.275-.125-.425-.375-.15-.25-.15-.525t.15-.525q.15-.25.425-.375l3.5-1.6L8.1 6q.125-.275.375-.425.25-.15.525-.15t.525.15q.25.15.375.425l1.6 3.5 3.5 1.6q.275.125.425.375.15.25.15.525t-.15.525q-.15.25-.425.375l-3.5 1.6L9.9 18q-.125.275-.375.425-.25.15-.525.15Z",
  outlet: "M201-120q-33 0-56.5-23.5T121-200v-318q-23-21-35.5-54t-.5-72l42-136q8-26 28.5-43t47.5-17h556q27 0 47 16.5t29 43.5l42 136q12 39-.5 71T841-518v318q0 33-23.5 56.5T761-120H201Zm368-440q27 0 41-18.5t11-41.5l-22-140h-78v148q0 21 14 36.5t34 15.5Zm-180 0q23 0 37.5-15.5T441-612v-148h-78l-22 140q-4 24 10.5 42t37.5 18Zm-178 0q18 0 31.5-13t16.5-33l22-154h-78l-40 134q-6 20 6.5 43t41.5 23Zm540 0q29 0 42-23t6-43l-42-134h-76l22 154q3 20 16.5 33t31.5 13Z",
  rank: "M120-120q-17 0-28.5-11.5T80-160v-400q0-17 11.5-28.5T120-600h140q17 0 28.5 11.5T300-560v400q0 17-11.5 28.5T260-120H120Zm290 0q-17 0-28.5-11.5T370-160v-640q0-17 11.5-28.5T410-840h140q17 0 28.5 11.5T590-800v640q0 17-11.5 28.5T550-120H410Zm290 0q-17 0-28.5-11.5T660-160v-320q0-17 11.5-28.5T700-520h140q17 0 28.5 11.5T880-480v320q0 17-11.5 28.5T840-120H700Z",
  clock: "M520-496v-144q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640v159q0 8 3 15.5t9 13.5l132 132q11 11 28 11t28-11q11-11 11-28t-11-28L520-496ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z",
  quiet: "M524-40q-84 0-157.5-32t-128-86.5Q184-213 152-286.5T120-444q0-128 72-232t193-146q22-8 41 5.5t18 36.5q-3 85 27 162t90 137q60 60 137 90t162 27q26-1 38.5 17.5T903-305q-44 120-147.5 192.5T524-40Z",
  bestDay: "M580-240q-42 0-71-29t-29-71q0-42 29-71t71-29q42 0 71 29t29 71q0 42-29 71t-71 29ZM200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-40q0-17 11.5-28.5T280-880q17 0 28.5 11.5T320-840v40h320v-40q0-17 11.5-28.5T680-880q17 0 28.5 11.5T720-840v40h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Z",
  slowDay: "m480-304-64 64q-11 11-28 11t-28-11q-11-11-11-28t11-28l64-64-64-64q-11-11-11-28t11-28q11-11 28-11t28 11l64 64 64-64q11-11 28-11t28 11q11 11 11 28t-11 28l-64 64 64 64q11 11 11 28t-11 28q-11 11-28 11t-28-11l-64-64ZM200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-40q0-17 11.5-28.5T280-880q17 0 28.5 11.5T320-840v40h320v-40q0-17 11.5-28.5T680-880q17 0 28.5 11.5T720-840v40h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Z",
  month: "M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-40q0-17 11.5-28.5T280-880q17 0 28.5 11.5T320-840v40h320v-40q0-17 11.5-28.5T680-880q17 0 28.5 11.5T720-840v40h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm280-240q-17 0-28.5-11.5T440-440q0-17 11.5-28.5T480-480q17 0 28.5 11.5T520-440q0 17-11.5 28.5T480-400Zm-160 0q-17 0-28.5-11.5T280-440q0-17 11.5-28.5T320-480q17 0 28.5 11.5T360-440q0 17-11.5 28.5T320-400Zm320 0q-17 0-28.5-11.5T600-440q0-17 11.5-28.5T640-480q17 0 28.5 11.5T680-440q0 17-11.5 28.5T640-400ZM480-240q-17 0-28.5-11.5T440-280q0-17 11.5-28.5T480-320q17 0 28.5 11.5T520-280q0 17-11.5 28.5T480-240Zm-160 0q-17 0-28.5-11.5T280-280q0-17 11.5-28.5T320-320q17 0 28.5 11.5T360-280q0 17-11.5 28.5T320-240Zm320 0q-17 0-28.5-11.5T600-280q0-17 11.5-28.5T640-320q17 0 28.5 11.5T680-280q0 17-11.5 28.5T640-240Z",
  item: "M340-600q46 0 93.5 11.5t88 35.5q40.5 24 69.5 60t39 85q4 19-8 33.5T591-360H89q-19 0-31-14.5T50-408q10-49 39.5-85t70-60q40.5-24 87.5-35.5t93-11.5ZM80-200q-17 0-28.5-11.5T40-240q0-17 11.5-28.5T80-280h520q17 0 28.5 11.5T640-240q0 17-11.5 28.5T600-200H80Zm0 160q-17 0-28.5-11.5T40-80q0-17 11.5-28.5T80-120h520q17 0 28.5 11.5T640-80q0 17-11.5 28.5T600-40H80Zm732 0h-52q-17 0-28.5-11.5T720-80v-280q0-108-70.5-188.5T475-661q-11-3-18-11.5t-9-19.5l-3-23q-2-18 10-31.5t30-13.5h155v-120q0-17 11.5-28.5T680-920q17 0 28.5 11.5T720-880v120h156q18 0 30 13t10 31L852-76q-2 15-13 25.5T812-40Z",
  loved: "M480-147q-14 0-28.5-5T426-168l-69-63q-106-97-191.5-192.5T80-634q0-94 63-157t157-63q53 0 100 22.5t80 61.5q33-39 80-61.5T660-854q94 0 157 63t63 157q0 115-85 211T602-230l-68 62q-11 11-25.5 16t-28.5 5Z",
  share: "M520-520v-356q143 15 241.5 114T876-520H520ZM441-85q-152-15-254.5-128T84-480q0-155 102.5-268T441-876v791Zm79 0v-356h356q-14 143-113.5 242.5T520-85Z",
  half: "M521-830q0-20 15-32t34-8q115 26 196.5 108.5T872-564q4 17-7.5 30.5T833-520H602q-4 0-7-2t-5-6q-9-21-25-37.5T529-591q-4-2-6-4.5t-2-6.5v-228ZM389-91q-134-31-221-139T81-480q0-142 87-249.5T389-869q20-5 36 8.5t16 34.5v226q0 1-6 8-34 14-54 44.5T361-480q0 37 20 66.5t54 43.5q2 1 6 8v228q0 21-16 34.5T389-91Zm176 2q-17 4-30.5-7.5T521-126v-233q0-4 2-7t6-5q20-9 36-25t25-36q1-2 11-8h232q18 0 30 15t8 34q-25 115-108 196.5T565-89Z",
  menu: "M479-422 203-148q-11 11-27.5 11.5T147-148q-11-11-11-28t11-28l382-382q-18-42-5-95t57-95q53-53 118-62t106 32q41 41 32 106t-62 118q-42 44-95 57t-95-5l-50 50 276 276q11 11 11.5 27.5T811-148q-11 11-28 11t-28-11L479-422Zm-186-40L173-582q-42-42-53-106t25-114q11-15 29.5-17t31.5 12l215 217-128 128Z",
  drink: "M200-120q-17 0-28.5-11.5T160-160q0-17 11.5-28.5T200-200h560q17 0 28.5 11.5T800-160q0 17-11.5 28.5T760-120H200Zm120-160q-66 0-113-47t-47-113v-320q0-33 23.5-56.5T240-840h560q33 0 56.5 23.5T880-760v120q0 33-23.5 56.5T800-560h-80v120q0 66-47 113t-113 47H320Zm400-360h80v-120h-80v120Z",
  dessert: "M120-560q0-51 29.5-92t74.5-58q18-91 89.5-150.5T480-920q95 0 166.5 59.5T736-710q45 17 74.5 58t29.5 92q0 75-53 119t-119 41L517-108q-5 11-14.5 16T482-87q-11 0-21-5t-15-16L294-400q-71 3-122.5-41T120-560Zm362 346 108-210q-24 12-52 18t-58 6q-27 0-54.5-6T372-424l110 210Z",
  side: "m185-560-77-74q-12-11-11.5-28t11.5-28q11-11 28-11t28 11l38 38v-8q2-13 7.5-24t14.5-20l113-113q11-11 25.5-17t30.5-6h174q16 0 30.5 6t25.5 17l113 113q9 9 14.5 20.5T758-659v7l38-38q11-11 28-11t28 11q12 12 11.5 28.5T851-634l-76 74H185Zm463 400H312q-32 0-55-21t-25-53l-20-264h536l-20 264q-2 32-25 53t-55 21Z",
  combo: "M160-120q-33 0-56.5-23.5T80-200v-80q0-17 11.5-28.5T120-320h720q17 0 28.5 11.5T880-280v80q0 33-23.5 56.5T800-120H160Zm320-300q-36 0-57 20t-77 20q-56 0-76-20t-56-20q-28 0-45.5 13.5T121-385q-16 5-28.5-6.5T80-420q0-17 11.5-29.5T119-470q17-9 37-19.5t58-10.5q56 0 76 20t56 20q36 0 57-20t77-20q56 0 77 20t57 20q36 0 56-20t76-20q36 0 57 10t38 19q16 8 27.5 21t11.5 30q0 17-12 28.5t-28 6.5q-29-8-45.5-21.5T750-420q-36 0-58 20t-78 20q-56 0-77-20t-57-20Zm0-420q74 0 145.5 13.5t128 42q56.5 28.5 91.5 74T880-600q0 17-11.5 28.5T840-560H120q-17 0-28.5-11.5T80-600q0-65 35-110.5t91.5-74q56.5-28.5 128-42T480-840Z",
  bill: "M240-80q-50 0-85-35t-35-85v-80q0-17 11.5-28.5T160-320h80v-536q0-7 6-9.5t11 2.5l29 29q6 6 14 6t14-6l32-32q6-6 14-6t14 6l32 32q6 6 14 6t14-6l32-32q6-6 14-6t14 6l32 32q6 6 14 6t14-6l32-32q6-6 14-6t14 6l32 32q6 6 14 6t14-6l32-32q6-6 14-6t14 6l32 32q6 6 14 6t14-6l29-29q5-5 11-2.5t6 9.5v656q0 50-35 85t-85 35H240Zm480-80q17 0 28.5-11.5T760-200v-560H320v440h320q17 0 28.5 11.5T680-280v80q0 17 11.5 28.5T720-160ZM400-680h160q17 0 28.5 11.5T600-640q0 17-11.5 28.5T560-600H400q-17 0-28.5-11.5T360-640q0-17 11.5-28.5T400-680Zm0 120h160q17 0 28.5 11.5T600-520q0 17-11.5 28.5T560-480H400q-17 0-28.5-11.5T360-520q0-17 11.5-28.5T400-560Zm280-40q-17 0-28.5-11.5T640-640q0-17 11.5-28.5T680-680q17 0 28.5 11.5T720-640q0 17-11.5 28.5T680-600Zm0 120q-17 0-28.5-11.5T640-520q0-17 11.5-28.5T680-560q17 0 28.5 11.5T720-520q0 17-11.5 28.5T680-480Z",
  up: "M108-255q-12-12-11.5-28.5T108-311l211-214q23-23 57-23t57 23l103 104 208-206h-64q-17 0-28.5-11.5T640-667q0-17 11.5-28.5T680-707h160q17 0 28.5 11.5T880-667v160q0 17-11.5 28.5T840-467q-17 0-28.5-11.5T800-507v-64L593-364q-23 23-57 23t-57-23L376-467 164-255q-11 11-28 11t-28-11Z",
  down: "M744-320 536-526 433-423q-23 23-57 23t-57-23L108-636q-11-11-11.5-27.5T108-692q11-11 28-11t28 11l212 212 103-103q23-23 57-23t57 23l207 207v-64q0-17 11.5-28.5T840-480q17 0 28.5 11.5T880-440v160q0 17-11.5 28.5T840-240H680q-17 0-28.5-11.5T640-280q0-17 11.5-28.5T680-320h64Z",
  flat: "M727-440H160q-17 0-28.5-11.5T120-480q0-17 11.5-28.5T160-520h567l-55-56q-12-12-11.5-28t12.5-28q12-11 28.5-11.5T729-632l123 124q12 12 12 28t-12 28L728-328q-11 11-27.5 11T672-328q-12-12-12-28.5t12-28.5l55-55Z",
};

export type SolidIconName = keyof typeof solidIcons;

export function SolidIcon({ name }: { name: SolidIconName }) {
  return (
    <svg class="icon solid" viewBox={name === "ai" ? "0 0 24 24" : "0 -960 960 960"} aria-hidden="true">
      <path d={solidIcons[name]} />
    </svg>
  );
}

export type IconName = keyof typeof icons;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

export function Toggle<Value extends string>({ label, options, value, onChange }: { label: string; options: { value: Value; label: string; icon?: IconName }[]; value: Value; onChange: (value: Value) => void }) {
  return (
    <div class="toggle" role="group" aria-label={label}>
      {options.map((option) => (
        <button type="button" key={option.value} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.icon && <Icon name={option.icon} />}
          {option.label}
        </button>
      ))}
    </div>
  );
}

const presets = [
  { label: "Whole year", days: undefined },
  { label: "Last 90 days", days: 90 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 7 days", days: 7 },
];

export const mealTimes = [
  { label: "Lunch", hours: [12, 13] },
  { label: "Dinner", hours: [19, 20, 21] },
];

const dayChoices = [
  { label: "Every day", days: undefined },
  { label: "Weekdays", days: [0, 1, 2, 3, 4] },
  { label: "Weekends", days: [5, 6] },
];

const sameHours = (a: number[] | undefined, b: number[]) => a?.join() === b.join();

export function readFood(manifest: SiteManifest, filter: Filter): string[] | undefined {
  if (!filter.items && !filter.categories) return undefined;
  return manifest.menu.filter((entry) => (!filter.items || filter.items.includes(entry.item)) && (!filter.categories || filter.categories.includes(entry.category))).map((entry) => entry.item);
}

export function chooseFood(manifest: SiteManifest, filter: Filter, chosen: string[]): Filter {
  const { items: _items, categories: _categories, ...rest } = filter;
  if (chosen.length === 0 || chosen.length === manifest.menu.length) return rest;
  const categories = [...new Set(manifest.menu.map((entry) => entry.category))].sort();
  const whole = categories.filter((category) => manifest.menu.every((entry) => entry.category !== category || chosen.includes(entry.item)));
  const covered = manifest.menu.filter((entry) => whole.includes(entry.category)).length;
  return covered === chosen.length ? { ...rest, categories: whole } : { ...rest, items: manifest.menu.filter((entry) => chosen.includes(entry.item)).map((entry) => entry.item) };
}

export function toggleName(names: string[], chosen: string[] | undefined, name: string): string[] | undefined {
  const next = names.filter((entry) => (entry === name ? !chosen?.includes(entry) : chosen?.includes(entry)));
  return next.length === 0 || next.length === names.length ? undefined : next;
}

export function changeFilter<Key extends keyof Filter>(filter: Filter, key: Key, value: Filter[Key] | undefined): Filter {
  const next = { ...filter };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function Option({ label, orders, checked, partly, onChange }: { label: string; orders: number; checked: boolean; partly?: boolean; onChange: () => void }) {
  return (
    <label class="option" data-empty={orders === 0 && !checked}>
      <input type="checkbox" checked={checked} disabled={orders === 0 && !checked} onChange={onChange} />
      <span class="box" data-partly={partly}>
        {partly ? <i /> : <Icon name="check" />}
      </span>
      <span class="option-name">{label}</span>
      <span class="option-count">{count(orders)}</span>
    </label>
  );
}

function When({ manifest, filter, onChange, group }: Props) {
  const { firstDay, days } = manifest;
  const last = days - 1;
  const from = filter.from ?? 0;
  const to = filter.to ?? last;
  const set = (first: number, end: number) => {
    const { from: _from, to: _to, ...rest } = filter;
    onChange(first === 0 && end === last ? rest : { ...rest, from: first, to: end });
  };
  const months: { label: string; year: number; from: number; to: number }[] = [];
  for (let day = 0; day < days; day++) {
    const date = toDate(firstDay, day);
    const month = months.at(-1);
    if (month && month.label === monthName(date)) month.to = day;
    else months.push({ label: monthName(date), year: date.getUTCFullYear(), from: day, to: day });
  }
  const type = (iso: string, apply: (day: number) => void) => {
    const day = toDay(firstDay, iso);
    if (day >= 0 && day <= last) apply(day);
  };
  return (
    <fieldset>
      <legend>When</legend>
      <div class="chips">
        {presets.map((preset) => {
          const start = preset.days ? days - preset.days : 0;
          return (
            <button type="button" class="chip" key={preset.label} aria-pressed={from === start && to === last} onClick={() => set(start, last)}>
              {preset.label}
            </button>
          );
        })}
      </div>
      <p class="hint">Or tap a month. Tap a second one to include everything between.</p>
      <div class="months">
        {months.map((month) => {
          const inside = filter.from !== undefined && month.from >= from && month.to <= to;
          return (
            <button type="button" key={month.from} aria-pressed={inside} aria-label={`${month.label} ${month.year}`} onClick={() => {
              const whole = months.some((entry) => entry.from === from && entry.to === to);
              if (whole && !inside) set(Math.min(from, month.from), Math.max(to, month.to));
              else set(month.from, month.to);
            }}>
              {month.label}
              <small>{String(month.year).slice(2)}</small>
            </button>
          );
        })}
      </div>
      <div class="chips day-choices">
        {dayChoices.map((choice) => (
          <button type="button" class="chip" key={choice.label} aria-pressed={filter.weekdays?.join() === choice.days?.join()} onClick={() => onChange(changeFilter(filter, "weekdays", choice.days))}>
            {choice.label}
          </button>
        ))}
      </div>
      <details>
        <summary>
          Exact dates <Icon name="open" />
        </summary>
        <label class="field">
          <span>First day</span>
          <input type="date" name={`${group}-from`} value={toIso(firstDay, from)} min={firstDay} max={toIso(firstDay, to)} onChange={(event) => type(event.currentTarget.value, (day) => day <= to && set(day, to))} />
        </label>
        <label class="field">
          <span>Last day</span>
          <input type="date" name={`${group}-to`} value={toIso(firstDay, to)} min={toIso(firstDay, from)} max={toIso(firstDay, last)} onChange={(event) => type(event.currentTarget.value, (day) => day >= from && set(from, day))} />
        </label>
      </details>
      <p class="hint">Showing {dateRange(toDate(firstDay, from), toDate(firstDay, to))}</p>
    </fieldset>
  );
}

function Hours({ filter, facets, onChange }: Props) {
  const open = [...facets.hours.keys()].sort((a, b) => a - b);
  const first = Math.min(11, ...open);
  const last = Math.max(23, ...open);
  const every = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const from = filter.hours?.[0] ?? first;
  const to = filter.hours?.at(-1) ?? last;
  const set = (start: number, end: number) => onChange(changeFilter(filter, "hours", start <= first && end >= last ? undefined : every.filter((hour) => hour >= start && hour <= end)));
  return (
    <fieldset>
      <legend>Time of day</legend>
      <div class="chips">
        <button type="button" class="chip" aria-pressed={!filter.hours} onClick={() => onChange(changeFilter(filter, "hours", undefined))}>
          All day
        </button>
        {mealTimes.map((meal) => (
          <button type="button" class="chip" key={meal.label} aria-pressed={sameHours(filter.hours, meal.hours)} onClick={() => onChange(changeFilter(filter, "hours", meal.hours))}>
            {meal.label}
          </button>
        ))}
      </div>
      <div class="between">
        <label class="field">
          <span>From</span>
          <select value={from} onChange={(event) => set(Number(event.currentTarget.value), Math.max(to, Number(event.currentTarget.value)))}>
            {every.map((hour) => (
              <option value={hour} key={hour}>
                {hourName(hour)}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Until</span>
          <select value={to} onChange={(event) => set(Math.min(from, Number(event.currentTarget.value)), Number(event.currentTarget.value))}>
            {every.map((hour) => (
              <option value={hour} key={hour}>
                {hourName(hour + 1)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

function Food({ manifest, facets, filter, onChange }: Props) {
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<string[]>([]);
  const chosen = readFood(manifest, filter) ?? [];
  const categories = [...new Set(manifest.menu.map((entry) => entry.category))].sort();
  const text = search.trim().toLowerCase();
  const toggle = (names: string[], on: boolean) => onChange(chooseFood(manifest, filter, on ? [...new Set([...chosen, ...names])] : chosen.filter((name) => !names.includes(name))));
  const found = manifest.menu.filter((entry) => entry.item.toLowerCase().includes(text));
  const item = (name: string) => <Option key={name} label={name} orders={facets.items.get(name) ?? 0} checked={chosen.includes(name)} onChange={() => toggle([name], !chosen.includes(name))} />;
  return (
    <fieldset>
      <legend>What food</legend>
      <label class="search">
        <Icon name="search" />
        <input type="search" placeholder="Find an item, like Coke" aria-label="Find a menu item" value={search} onInput={(event) => setSearch(event.currentTarget.value)} />
      </label>
      {text ? (
        found.length ? (
          found.map((entry) => item(entry.item))
        ) : (
          <p class="hint">Nothing on the menu matches “{search.trim()}”.</p>
        )
      ) : (
        categories.map((category) => {
          const names = manifest.menu.filter((entry) => entry.category === category).map((entry) => entry.item);
          const on = names.filter((name) => chosen.includes(name)).length;
          const open = opened.includes(category);
          return (
            <div class="food" key={category}>
              <div class="food-row">
                <Option label={category} orders={facets.categories.get(category) ?? 0} checked={on === names.length} partly={on > 0 && on < names.length} onChange={() => toggle(names, on !== names.length)} />
                <button type="button" class="expand" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} items in ${category}`} onClick={() => setOpened(open ? opened.filter((name) => name !== category) : [...opened, category])}>
                  <Icon name="open" />
                </button>
              </div>
              {open && <div class="food-items">{names.map(item)}</div>}
            </div>
          );
        })
      )}
    </fieldset>
  );
}

export function Filters(props: Props) {
  const { manifest, facets, filter, onChange } = props;
  const list = (legend: string, key: "outlets" | "orderTypes" | "payments") => (
    <fieldset>
      <legend>{legend}</legend>
      {manifest[key].map((name) => (
        <Option key={name} label={nameOf(name)} orders={facets[key].get(name) ?? 0} checked={filter[key]?.includes(name) ?? false} onChange={() => onChange(changeFilter(filter, key, toggleName(manifest[key], filter[key], name)))} />
      ))}
    </fieldset>
  );
  return (
    <div class="filters">
      <When {...props} />
      {list("Which outlet", "outlets")}
      <Food {...props} />
      <Hours {...props} />
      {list("How they ordered", "orderTypes")}
      {list("How they paid", "payments")}
      <p class="hint">The number beside each choice is how many orders it has.</p>
    </div>
  );
}

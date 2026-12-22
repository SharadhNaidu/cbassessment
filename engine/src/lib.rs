const CODES: usize = 256;
const HOURS: usize = 24;
const QUANTITIES: usize = 4;
const MEASURES: usize = 3;
const TOTALS: usize = 4;
const NO_SORT: u32 = u32::MAX;

pub struct Filter {
    channels: [u8; CODES],
    codes: [u8; CODES],
    hours: [u8; HOURS],
    search_channels: [u8; CODES],
    search_codes: [u8; CODES],
    dates: Vec<u8>,
}

pub struct Engine {
    orders: usize,
    lines: usize,
    days: usize,
    core: Vec<u8>,
    details: Vec<u8>,
    prices: [u32; CODES],
    categories: [u8; CODES],
    filter: Filter,
    order_day: Vec<u16>,
    order_hour: Vec<u8>,
    order_channel: Vec<u8>,
    order_start: Vec<u32>,
    order_bill: Vec<u32>,
    order_time: Vec<u32>,
    order_rank: Vec<u32>,
    ranks: usize,
    day_start: Vec<u32>,
    line_code: Vec<u8>,
    line_order: Vec<u32>,
    code_revenue: [u32; CODES],
    results: Vec<u32>,
    newest: Vec<u32>,
    sorted: Vec<u32>,
    sorted_by: (u32, u32),
    rows: Vec<u32>,
}

impl Engine {
    fn new(orders: usize, lines: usize, days: usize) -> Self {
        let results = TOTALS + (days + HOURS + CODES) * MEASURES + CODES * 2;
        Self {
            orders,
            lines,
            days,
            core: vec![0; orders * 4 + lines * 2],
            details: vec![0; orders * 5],
            prices: [0; CODES],
            categories: [0; CODES],
            filter: Filter {
                channels: [1; CODES],
                codes: [1; CODES],
                hours: [1; HOURS],
                search_channels: [1; CODES],
                search_codes: [1; CODES],
                dates: vec![1; days],
            },
            order_day: Vec::with_capacity(orders),
            order_hour: Vec::with_capacity(orders),
            order_channel: Vec::with_capacity(orders),
            order_start: Vec::with_capacity(orders + 1),
            order_bill: Vec::new(),
            order_time: Vec::new(),
            order_rank: Vec::new(),
            ranks: 0,
            day_start: vec![0; days + 1],
            line_code: Vec::with_capacity(lines),
            line_order: Vec::with_capacity(lines),
            code_revenue: [0; CODES],
            results: vec![0; results],
            newest: Vec::new(),
            sorted: Vec::new(),
            sorted_by: (NO_SORT, 0),
            rows: Vec::with_capacity(lines),
        }
    }

    fn load_core(&mut self, items: usize) -> bool {
        if items * QUANTITIES > CODES || self.order_start.len() > 0 {
            return false;
        }
        let core = std::mem::take(&mut self.core);
        let (day_steps, rest) = core.split_at(self.orders);
        let (hour_steps, rest) = rest.split_at(self.orders);
        let (channel_steps, rest) = rest.split_at(self.orders);
        let (sizes, rest) = rest.split_at(self.orders);
        let (item_steps, quantities) = rest.split_at(self.lines);
        let (mut day, mut hour, mut channel, mut line) = (0usize, 0u8, 0u8, 0usize);

        self.order_start.push(0);
        for order in 0..self.orders {
            day += day_steps[order] as usize;
            hour = hour.wrapping_add(hour_steps[order]);
            channel = channel.wrapping_add(channel_steps[order]);
            let end = line + sizes[order] as usize;
            if day >= self.days || hour as usize >= HOURS || end > self.lines || end == line {
                return false;
            }
            let mut next_item = 0usize;
            while line < end {
                let item = next_item + item_steps[line] as usize;
                let quantity = quantities[line] as usize;
                if item >= items || quantity >= QUANTITIES {
                    return false;
                }
                self.line_code.push((item * QUANTITIES + quantity) as u8);
                self.line_order.push(order as u32);
                next_item = item + 1;
                line += 1;
            }
            self.order_day.push(day as u16);
            self.order_hour.push(hour);
            self.order_channel.push(channel);
            self.order_start.push(end as u32);
            self.day_start[day + 1] = order as u32 + 1;
        }
        for day in 0..self.days {
            self.day_start[day + 1] = self.day_start[day + 1].max(self.day_start[day]);
        }
        for code in 0..items * QUANTITIES {
            self.code_revenue[code] = self.prices[code / QUANTITIES] * (code % QUANTITIES + 1) as u32;
        }
        line == self.lines
    }

    fn load_details(&mut self) -> bool {
        if self.order_start.len() != self.orders + 1 || self.order_bill.len() > 0 {
            return false;
        }
        let details = std::mem::take(&mut self.details);
        let count = self.orders;
        for order in 0..count {
            let byte = |plane: usize| details[count * plane + order] as u32;
            let second = byte(3) | byte(4) << 8;
            if second >= 3600 {
                return false;
            }
            self.order_bill.push(byte(0) | byte(1) << 8 | byte(2) << 16);
            self.order_time.push(self.order_day[order] as u32 * 86400 + self.order_hour[order] as u32 * 3600 + second);
        }

        let mut newest_orders: Vec<u32> = (0..count as u32).collect();
        newest_orders.sort_unstable_by_key(|&order| {
            let order = order as usize;
            std::cmp::Reverse((self.order_time[order] as u64) << 32 | self.order_bill[order] as u64)
        });

        self.order_rank = vec![0; count];
        self.newest = Vec::with_capacity(self.lines);
        let mut previous = u32::MAX;
        for &order in &newest_orders {
            let order = order as usize;
            if self.order_time[order] != previous {
                self.ranks += 1;
                previous = self.order_time[order];
            }
            self.order_rank[order] = self.ranks as u32 - 1;
            self.newest.extend(self.order_start[order]..self.order_start[order + 1]);
        }
        for rank in &mut self.order_rank {
            *rank = self.ranks as u32 - 1 - *rank;
        }
        true
    }

    fn refresh(&mut self, from: usize, to: usize) {
        self.results.fill(0);
        let last = (to + 1).min(self.days);
        if from >= last {
            return;
        }
        let (totals, rest) = self.results.split_at_mut(TOTALS);
        let (by_day, rest) = rest.split_at_mut(self.days * MEASURES);
        let (by_hour, rest) = rest.split_at_mut(HOURS * MEASURES);
        let (by_channel, rest) = rest.split_at_mut(CODES * MEASURES);
        let (by_code, by_category_set) = rest.split_at_mut(CODES);

        for order in self.day_start[from] as usize..self.day_start[last] as usize {
            let channel = self.order_channel[order];
            let hour = self.order_hour[order] as usize;
            if self.filter.channels[channel as usize] == 0 || self.filter.hours[hour] == 0 || self.filter.dates[self.order_day[order] as usize] == 0 {
                continue;
            }
            let codes = &self.line_code[self.order_start[order] as usize..self.order_start[order + 1] as usize];
            let (mut revenue, mut units, mut records, mut categories) = (0u32, 0u32, 0u32, 0u8);
            for &code in codes {
                let code = code as usize;
                if self.filter.codes[code] != 0 {
                    revenue += self.code_revenue[code];
                    units += (code % QUANTITIES) as u32 + 1;
                    records += 1;
                    categories |= self.categories[code];
                    by_code[code] += 1;
                }
            }
            if records == 0 {
                continue;
            }
            totals[0] += revenue;
            totals[1] += 1;
            totals[2] += units;
            totals[3] += records;
            by_category_set[categories as usize] += 1;
            let day = self.order_day[order] as usize;
            for group in [&mut by_day[day * MEASURES..][..MEASURES], &mut by_hour[hour * MEASURES..][..MEASURES], &mut by_channel[channel as usize * MEASURES..][..MEASURES]] {
                group[0] += revenue;
                group[1] += 1;
                group[2] += units;
            }
        }
    }

    fn sort_key(&self, column: u32, line: u32) -> usize {
        let code = self.line_code[line as usize] as usize;
        let order = self.line_order[line as usize] as usize;
        match column {
            0 => self.order_rank[order] as usize,
            1 => self.order_bill[order] as usize,
            2 => code / QUANTITIES,
            3 => self.categories[code].trailing_zeros() as usize,
            4 => self.prices[code / QUANTITIES] as usize,
            5 => code % QUANTITIES,
            6 => self.code_revenue[code] as usize,
            _ => self.order_channel[order] as usize,
        }
    }

    fn sort(&mut self, column: u32, descending: u32, divide: usize, modulo: usize) {
        let wanted = (column | (divide as u32) << 8 | (modulo as u32) << 16, descending);
        if self.sorted_by == wanted {
            return;
        }
        let key = |line: u32| self.sort_key(column, line) / divide % modulo_or_max(modulo);
        let size = self.newest.iter().map(|&line| key(line)).max().unwrap_or(0) + 1;
        let place = |line: u32| if descending == 0 { key(line) } else { size - 1 - key(line) };
        let mut next = vec![0u32; size + 1];
        for &line in &self.newest {
            next[place(line) + 1] += 1;
        }
        for slot in 0..size {
            next[slot + 1] += next[slot];
        }
        let mut sorted = vec![0u32; self.newest.len()];
        for &line in &self.newest {
            let slot = &mut next[place(line)];
            sorted[*slot as usize] = line;
            *slot += 1;
        }
        self.sorted = sorted;
        self.sorted_by = wanted;
    }

    fn arrange(&mut self, from: usize, to: usize, first_bill: u32, last_bill: u32) -> usize {
        self.rows.clear();
        let last = (to + 1).min(self.days);
        if from >= last {
            return 0;
        }
        let orders = self.day_start[from]..self.day_start[last];
        for &line in &self.sorted {
            let order = self.line_order[line as usize];
            let code = self.line_code[line as usize] as usize;
            if !orders.contains(&order) || self.filter.codes[code] == 0 {
                continue;
            }
            let channel = self.order_channel[order as usize] as usize;
            if self.filter.channels[channel] == 0 || self.filter.hours[self.order_hour[order as usize] as usize] == 0 || self.filter.dates[self.order_day[order as usize] as usize] == 0 {
                continue;
            }
            let bill = self.order_bill[order as usize];
            if self.filter.search_codes[code] != 0 || self.filter.search_channels[channel] != 0 || (first_bill <= bill && bill <= last_bill) {
                self.rows.push(line);
            }
        }
        self.rows.len()
    }
}

fn modulo_or_max(modulo: usize) -> usize {
    if modulo == 0 { usize::MAX } else { modulo }
}

#[unsafe(no_mangle)]
pub extern "C" fn create(orders: usize, lines: usize, days: usize) -> *mut Engine {
    Box::into_raw(Box::new(Engine::new(orders, lines, days)))
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn pointer(engine: *mut Engine, buffer: u32) -> *mut u8 {
    let engine = unsafe { &mut *engine };
    match buffer {
        0 => engine.core.as_mut_ptr(),
        1 => engine.details.as_mut_ptr(),
        2 => engine.prices.as_mut_ptr().cast(),
        3 => engine.categories.as_mut_ptr(),
        4 => engine.filter.channels.as_mut_ptr(),
        5 => engine.filter.codes.as_mut_ptr(),
        6 => engine.filter.hours.as_mut_ptr(),
        7 => engine.filter.search_channels.as_mut_ptr(),
        8 => engine.filter.search_codes.as_mut_ptr(),
        9 => engine.results.as_mut_ptr().cast(),
        10 => engine.rows.as_mut_ptr().cast(),
        11 => engine.line_code.as_mut_ptr(),
        12 => engine.line_order.as_mut_ptr().cast(),
        13 => engine.order_channel.as_mut_ptr(),
        14 => engine.order_bill.as_mut_ptr().cast(),
        15 => engine.order_time.as_mut_ptr().cast(),
        16 => engine.filter.dates.as_mut_ptr(),
        _ => std::ptr::null_mut(),
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn load_core(engine: *mut Engine, items: usize) -> bool {
    unsafe { &mut *engine }.load_core(items)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn load_details(engine: *mut Engine) -> bool {
    unsafe { &mut *engine }.load_details()
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn refresh(engine: *mut Engine, from: usize, to: usize) {
    unsafe { &mut *engine }.refresh(from, to)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn arrange(engine: *mut Engine, column: u32, descending: u32, divide: usize, modulo: usize, from: usize, to: usize, first_bill: u32, last_bill: u32) -> usize {
    let engine = unsafe { &mut *engine };
    if engine.newest.is_empty() || divide == 0 {
        return 0;
    }
    engine.sort(column, descending, divide, modulo);
    engine.arrange(from, to, first_bill, last_bill)
}

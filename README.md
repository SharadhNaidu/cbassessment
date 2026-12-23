# BURGER TOWN SALES DASHBOARD

live at **https://cb.sharadh.blog**

i took one excel file with 300,000 rows and turned it into a dashboard where every tap answers in milliseconds. you can filter it, read it in plain words, or just ask it a question.

![the dashboard on desktop and phone, with the main results](docs/overview.png)

## what it does

- shows total sales, orders, average bill, items sold and total records
- filters by date, day, hour, outlet, food, order type and payment
- draws line, column, bar and donut charts, and lets you build your own
- lists every order with search, sorting and csv export
- picks the insights that matter for whatever you are looking at
- answers typed questions like "which outlet sells the most wraps?"
- works on phones, and keeps your filters in the link so you can share a view

## how it works

![the full architecture in three steps](docs/architecture.png)

most dashboards ask a server for new numbers on every click. i did not want that wait. so i send the whole year of data to the browser once, in a very small file, and the browser does the maths from there. the server is only needed to load the page and to talk to the ai.

### part 1: the database

![three tables and how they connect](docs/schema.png)

the excel sheet repeats the outlet, time and payment on every row. i split it into three tables so each fact is stored once and cannot disagree with itself.

the import runs 11 checks for things like empty cells, repeated items and unknown outlets. then it rebuilds the sheet from the tables and compares it with the original, row by row. if anything is different, it stops and the old database stays as it was.

### part 2: packing the data

![how the data becomes 18 times smaller](docs/packing.png)

the database is for checking and preparing. the browser gets two packed files instead. after packing, i unpack all 110,478 orders again and compare each one with the database, so nothing is lost on the way.

### part 3: the engine

![what happens after one tap](docs/engine.png)

i wrote the engine in rust and compiled it to webassembly, which lets it run inside the browser. it is only 35 kb. it handles filtering, totals, sorting and search.

### part 4: the ai

![how a question becomes an answer](docs/ai.png)

ai can sound sure and still be wrong about numbers. so it never writes one here. it turns the question into a small plan, my server checks that plan, and the engine calculates the answer from the real data.

the insights follow the same idea. my code works out the true facts, and the ai only picks which ones to show.

### part 5: deployment

![how a visitor reaches the server](docs/deployment.png)

it runs on a small aws server behind a cloudflare tunnel. the first view is already inside the page, so the main numbers show before the engine has loaded.

## results

![time to refresh the dashboard with each option](docs/results.png)

| what i measured | result |
|---|---|
| size of the full data | 707 kb, down from 12,885 kb |
| recalculating the totals | 0.2 to 2.1 ms |
| tap to new numbers, desktop | 26 ms |
| tap to new numbers, simulated mid-range phone | 79 ms |
| data ready, simulated mid-range phone on 4g | 1.3 seconds |
| 150 random filters compared with duckdb | 0 wrong |

the phone numbers come from chrome with the processor slowed 4 times and a 9 mbps connection, measured on the live site.

## why i chose these

| choice | why | what i gave up |
|---|---|---|
| duckdb | reads excel directly, lives in one file, and was the fastest of the four databases i tested on the aws server for dashboard totals | not made for many people writing at once, which i do not need |
| maths in the browser | no waiting for the network on every filter | the browser downloads about 0.7 mb |
| my own packed files | smaller than parquet and quick to open | i had to write and test the format myself |
| rust and webassembly | about 14 times faster than the next best option in the test above | one more language in the project |
| preact, with my own charts | 5 kb in my test, against 62 kb for react | i had to build the charts by hand |
| deepseek | quick and cheap, and it only has to write a plan | needs an outside service, so there is a fallback |

## what i assumed

- prices are in rupees, because the file does not say
- one bill number is one order
- the data does not change, so the import accepts only this exact file. new data means updating the expected values in `server/src/import.ts`
- cash, card and coupon are one option in the file, so they cannot be separated

## run it yourself

you need node 24 or newer, rust, and the original `data.xlsx`. the file is not in this repository.

```bash
git clone https://github.com/SharadhNaidu/cbassessment
cd cbassessment
rustup target add wasm32-unknown-unknown

mkdir -p server/data
cp /path/to/data.xlsx server/data/data.xlsx

npm ci --prefix server
npm ci --prefix site

npm run --prefix server import
npm run --prefix server pack
npm run --prefix server build:engine
npm run --prefix site build
npm start --prefix server
```

then open http://localhost:3000

for the ai, add your key to a `.env` file in the main folder. everything else works without it.

```
DEEPSEEK_API_KEY=your_key
```

## where things are

| folder | what is inside |
|---|---|
| `server/db` | the database schema |
| `server/src` | import, packing, the web server and the ai routes |
| `engine` | the rust engine and the code that connects it to the browser |
| `site` | the dashboard |
| `docs` | the images on this page |

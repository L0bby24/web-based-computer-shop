# Web-Based Computer Shop

A web-based computer shop (internet cafe) system for a sample shop, Play Ar One Computer Shop: PC timers, customer accounts with top-ups, snack and printing sales, shift closing, a sales calendar, receipt photos, PC records and an owner's summary. All people and sales in it are made up.

Built with SvelteKit, TypeScript, Tailwind CSS, DaisyUI and SQLite (sql.js), which runs inside the browser.

## Run it

```
yarn
yarn dev
```

| Command | What it does |
|---|---|
| `yarn test` | Runs the tests |
| `yarn typecheck` | Checks types |
| `yarn build` | Builds the static site into `build` |

Use `yarn typecheck`, not `yarn check`. `yarn check` is one of Yarn's own commands.

## Where things are

- `src/lib/schema.sql`: the database tables and their rules
- `src/lib/shop.ts`: everything the shop can do, plus the report queries
- `src/lib/shop.test.ts`: the tests
- `src/lib/app.svelte.ts`: opens the database and saves it in the browser
- `src/lib/items`: pictures of the counter items. To use a real photo of an item, add it under the same name (for example `chips.jpg`) and delete the `.svg`
- `src/routes`: one folder per screen

## How the money works

- Amounts are whole centavos, so totals have no decimal rounding errors.
- Every movement of money is one entry whose debits equal its credits. Entries that do not balance are rejected.
- Member load is a liability when it is paid and becomes income when it is spent on PC time. Unused time goes back to the member's load.
- Time can be any length up to 24 hours, paid at the start. Open time has no limit: it is charged by the minute at the end, from the member's load first and then in cash.
- The hourly rate can be changed on the PCs screen. Every rate is kept, and the newest one applies to time sold from then on. Open time keeps the rate it started with.
- Each change is a transaction: either every step is saved or none are.

## Sample data

The first visit fills the shop with made-up records from August 1, 2026 to the current day, up to one year of them. **Restore sample data** at the bottom of the page builds them again.

## Limits

- Data stays in one browser. A real shop would need a shared server and database.
- Customers sign in with a username and PIN, and only a salted hash of the PIN is kept. Because the database is in the visitor's own browser, this shows how sign-in works but does not protect anything. A real shop would check the PIN on a server.
- The cashier screens have no sign-in yet. The sample cashier, Lisa, is always signed in.
- Starting a session runs a timer. It does not unlock a real PC.

## Try the top-up

1. Open the customer screen in one tab and the cashier screen in another.
2. Sign in as `rica` with PIN `1234` and ask for a top-up.
3. In the cashier tab, open Accounts and choose **Cash received**.

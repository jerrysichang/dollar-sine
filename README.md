# Expenses

A phone-first household tab for two people. You share one password, add what either of you paid, and split it anywhere from all yours to all theirs. Each expense keeps its own currency, so a dollar dinner and a euro train stay on separate balances. Either person can record a payment against one of those balances.

The look follows the Welm design system: warm stone surfaces, Inter for text, Plus Jakarta Sans for titles, and pill buttons.

## Run it locally

```bash
npm install
npm run dev
```

Open the local URL the dev server prints. The first visit asks for both names and a shared password (at least 8 characters). After that, each phone signs in by picking a name and entering that password. The amount on a new expense can be any major currency.

Local data is stored in a `.pglite` folder. With `DATABASE_URL` set, the app uses Postgres and applies the files in `migrations/` on startup.

## Free host

[Railway](https://railway.com) has a $0 plan with $5 of usage a month, which is enough for two people. Create a project, add Postgres, and deploy this repo. Set the app’s `DATABASE_URL` to the private URL of that database. The first visit on a phone asks for both names and the shared password. After a few quiet minutes the free service sleeps, and the next open takes a moment to wake. The ledger stays stored.

## What’s included

- Household setup and a shared password, stored as a scrypt hash
- A session that stays on the phone
- Expenses with a payer, a date, a currency, and a split from 0% to 100%
- A balance in each currency, and settle-up payments in that same list
- Light and dark, following the Welm stone palette

# Expenses

A phone-first household tab for two people. You share one password, add what either of you paid, and split it evenly, as a personal expense, or by a custom share. The balance updates for both of you, and either person can record a payment that settles it.

The look follows the Welm design system: warm stone surfaces, Inter for text, Plus Jakarta Sans for titles, and pill buttons.

## Run it locally

```bash
npm install
npm run dev
```

Open the local URL the dev server prints. The first visit asks for both names, a shared password (at least 8 characters), and a currency. After that, each phone signs in by picking a name and entering that password.

Local data is stored in a `.pglite` folder. The published app uses its own Postgres database instead.

## What’s included

- Household setup and a shared password, stored as a scrypt hash
- A session that stays on the phone
- Expenses with a payer, a split, a category, and a date
- A running balance and settle-up payments
- Light and dark, following the Welm stone palette

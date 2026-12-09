# Expenses

A phone-first household tab for two people. You share one password, add what either of you paid, and split it anywhere from all yours to all theirs. Each expense keeps its own currency. Either person can record a payment against one of those balances.

The tab is separate from 103e9. It uses the same Firebase project, in its own document, and a different password from the 103e9 sync phrase. GitHub Pages hosts the site. The ledger is not in this repository.

The look follows the Welm design system: warm stone surfaces, Inter for text, Plus Jakarta Sans for titles, and pill buttons.

## Run it locally

```bash
npm install
npm run dev
```

Open the local URL the dev server prints. The first visit can start a new tab: two names and a shared password of at least 8 characters. After that, each phone opens the same tab with that password and picks a name.

## On a phone

A GitHub Actions workflow publishes the site from `main`. Once GitHub Pages is turned on, both phones open [https://jerrysichang.github.io/dollar-sine/](https://jerrysichang.github.io/dollar-sine/).

This repository is private. GitHub's free plan serves Pages for a public repository, which is how 103e9 is hosted. The ledger is not in the repository. The first phone starts the tab. The second phone opens it with the same password and picks the other name.

Every expense and payment keeps a saved copy. History, in the round menu, opens a past copy without changing the live tab. This phone also keeps the last copy it loaded.

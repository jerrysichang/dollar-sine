import assert from "node:assert/strict";
import {
  buildShares,
  buildSharesFromOther,
  computeBalances,
  computeBalancesByCurrency,
  expenseEffect,
  inferMode,
  sharesFromPercent,
} from "../src/lib/split.ts";
import { formatSigned, parseMinor } from "../src/lib/money.ts";

const alex = "alex";
const sam = "sam";

const even = buildShares(1001, alex, sam, "even");
assert.deepEqual(even, [
  { personId: alex, shareCents: 501 },
  { personId: sam, shareCents: 500 },
]);

const mine = buildShares(4000, sam, alex, "mine");
assert.equal(mine.find((share) => share.personId === alex)?.shareCents, 0);

const custom = buildSharesFromOther(8000, alex, sam, 2500);
assert.equal(custom.find((share) => share.personId === sam)?.shareCents, 2500);

assert.deepEqual(sharesFromPercent(23400, alex, sam, 50), [
  { personId: alex, shareCents: 11700 },
  { personId: sam, shareCents: 11700 },
]);
assert.equal(sharesFromPercent(3, alex, sam, 50)[0]?.shareCents, 2);

assert.equal(inferMode(1000, 0), "mine");
assert.equal(inferMode(1000, 500), "even");
assert.equal(inferMode(1000, 200), "custom");

const balances = computeBalances(
  [alex, sam],
  [
    {
      paidBy: alex,
      amountCents: 1000,
      shares: [
        { personId: alex, shareCents: 500 },
        { personId: sam, shareCents: 500 },
      ],
    },
    { paidBy: sam, amountCents: 4000, shares: mine },
  ],
  [{ fromPerson: sam, toPerson: alex, amountCents: 200 }],
);
assert.equal(balances[alex], 500 - 200);
assert.equal(balances[sam], -balances[alex]);

const byCurrency = computeBalancesByCurrency(
  [alex, sam],
  [
    {
      paidBy: sam,
      amountCents: 3456,
      currency: "USD",
      shares: [
        { personId: sam, shareCents: 1728 },
        { personId: alex, shareCents: 1728 },
      ],
    },
    {
      paidBy: alex,
      amountCents: 1300,
      currency: "EUR",
      shares: [
        { personId: alex, shareCents: 0 },
        { personId: sam, shareCents: 1300 },
      ],
    },
  ],
  [],
);
assert.equal(byCurrency.USD[alex], -1728);
assert.equal(byCurrency.USD[sam], 1728);
assert.equal(byCurrency.EUR[alex], 1300);
assert.equal(byCurrency.EUR[sam], -1300);
assert.equal(
  expenseEffect("sam", 3456, byCurrency.USD ? [
    { personId: sam, shareCents: 1728 },
    { personId: alex, shareCents: 1728 },
  ] : [], alex),
  -1728,
);

assert.equal(parseMinor("42.5", "USD"), 4250);
assert.equal(parseMinor("0.00", "USD", true), 0);
assert.equal(parseMinor("0", "USD"), null);
assert.equal(parseMinor("12.345", "USD"), null);
assert.equal(parseMinor("234", "JPY"), 234);
assert.equal(parseMinor("234.5", "JPY"), null);
assert.equal(parseMinor("1.234", "KWD"), 1234);
assert.equal(formatSigned(-1728, "USD"), "−$17.28");
assert.equal(formatSigned(1728, "USD"), "+$17.28");

console.log("split checks passed");

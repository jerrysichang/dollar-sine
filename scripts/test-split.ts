import assert from "node:assert/strict";
import { buildShares, computeBalances, inferMode } from "../src/lib/split.ts";
import { parseCents } from "../src/lib/money.ts";

const alex = "alex";
const sam = "sam";

const even = buildShares(1001, alex, sam, "even");
assert.deepEqual(even, [
  { personId: alex, shareCents: 501 },
  { personId: sam, shareCents: 500 },
]);

const mine = buildShares(4000, sam, alex, "mine");
assert.equal(mine.find((share) => share.personId === alex)?.shareCents, 0);

const custom = buildShares(8000, alex, sam, "custom", 2500);
assert.equal(custom.find((share) => share.personId === sam)?.shareCents, 2500);

assert.equal(inferMode(1000, 0), "mine");
assert.equal(inferMode(1000, 500), "even");
assert.equal(inferMode(1000, 200), "custom");

const balances = computeBalances(
  [alex, sam],
  [
    { paidBy: alex, amountCents: 1000, shares: even.map((share) => ({ ...share, shareCents: share.personId === sam ? 500 : 500 })) },
    { paidBy: sam, amountCents: 4000, shares: mine },
  ],
  [{ fromPerson: sam, toPerson: alex, amountCents: 200 }],
);
assert.equal(balances[alex], 500 - 200);
assert.equal(balances[sam], -balances[alex]);

assert.equal(parseCents("42.5"), 4250);
assert.equal(parseCents("0.00", true), 0);
assert.equal(parseCents("0"), null);
assert.equal(parseCents("12.345"), null);

console.log("split checks passed");

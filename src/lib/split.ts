export type Share = { personId: string; shareCents: number };

export type SplitMode = "even" | "mine" | "custom";

export type ExpenseSlice = {
  paidBy: string;
  amountCents: number;
  currency?: string;
  shares: Share[];
};

export type SettlementSlice = {
  fromPerson: string;
  toPerson: string;
  amountCents: number;
  currency?: string;
};

export function buildShares(
  amountCents: number,
  payerId: string,
  otherId: string,
  mode: SplitMode,
  customOtherCents?: number,
): Share[] {
  let other = 0;
  if (mode === "even") {
    other = Math.floor(amountCents / 2);
  } else if (mode === "custom") {
    other = requireOtherShare(amountCents, customOtherCents);
  }
  return [
    { personId: payerId, shareCents: amountCents - other },
    { personId: otherId, shareCents: other },
  ];
}

export function buildSharesFromOther(
  amountCents: number,
  payerId: string,
  otherId: string,
  otherShareCents: number,
): Share[] {
  const other = requireOtherShare(amountCents, otherShareCents);
  return [
    { personId: payerId, shareCents: amountCents - other },
    { personId: otherId, shareCents: other },
  ];
}

function requireOtherShare(amountCents: number, otherShareCents: number | undefined): number {
  if (
    otherShareCents == null ||
    !Number.isInteger(otherShareCents) ||
    otherShareCents < 0 ||
    otherShareCents > amountCents
  ) {
    throw new Error("That share doesn't fit the total.");
  }
  return otherShareCents;
}

export function sharesFromPercent(
  amountCents: number,
  firstId: string,
  secondId: string,
  firstPercent: number,
): Share[] {
  if (!Number.isInteger(firstPercent) || firstPercent < 0 || firstPercent > 100) {
    throw new Error("Choose a split from 0 to 100.");
  }
  if (!Number.isInteger(amountCents) || amountCents < 0) {
    throw new Error("That share doesn't fit the total.");
  }
  const first = Math.round((amountCents * firstPercent) / 100);
  return [
    { personId: firstId, shareCents: first },
    { personId: secondId, shareCents: amountCents - first },
  ];
}

export function inferMode(amountCents: number, otherShareCents: number): SplitMode {
  if (otherShareCents === 0) return "mine";
  if (otherShareCents === Math.floor(amountCents / 2)) return "even";
  return "custom";
}

export function expenseEffect(
  paidBy: string,
  amountCents: number,
  shares: Share[],
  personId: string,
): number {
  const mine = shares.find((share) => share.personId === personId)?.shareCents ?? 0;
  const paid = paidBy === personId ? amountCents : 0;
  return paid - mine;
}

export function settlementEffect(
  fromPerson: string,
  toPerson: string,
  amountCents: number,
  personId: string,
): number {
  if (fromPerson === personId) return amountCents;
  if (toPerson === personId) return -amountCents;
  return 0;
}

export function computeBalances(
  personIds: string[],
  expenses: ExpenseSlice[],
  settlements: SettlementSlice[],
): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const id of personIds) balances[id] = 0;
  for (const expense of expenses) {
    for (const share of expense.shares) {
      if (share.personId === expense.paidBy) continue;
      balances[expense.paidBy] = (balances[expense.paidBy] ?? 0) + share.shareCents;
      balances[share.personId] = (balances[share.personId] ?? 0) - share.shareCents;
    }
  }
  for (const settlement of settlements) {
    balances[settlement.fromPerson] =
      (balances[settlement.fromPerson] ?? 0) + settlement.amountCents;
    balances[settlement.toPerson] = (balances[settlement.toPerson] ?? 0) - settlement.amountCents;
  }
  return balances;
}

export function computeBalancesByCurrency(
  personIds: string[],
  expenses: ExpenseSlice[],
  settlements: SettlementSlice[],
): Record<string, Record<string, number>> {
  const currencies = new Set<string>();
  for (const expense of expenses) currencies.add(expense.currency ?? "USD");
  for (const settlement of settlements) currencies.add(settlement.currency ?? "USD");
  const balances: Record<string, Record<string, number>> = {};
  for (const currency of currencies) {
    balances[currency] = computeBalances(
      personIds,
      expenses.filter((expense) => (expense.currency ?? "USD") === currency),
      settlements.filter((settlement) => (settlement.currency ?? "USD") === currency),
    );
  }
  return balances;
}

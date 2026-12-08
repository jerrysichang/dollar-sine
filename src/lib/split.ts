export type Share = { personId: string; shareCents: number };

export type SplitMode = "even" | "mine" | "custom";

export type ExpenseSlice = {
  paidBy: string;
  amountCents: number;
  shares: Share[];
};

export type SettlementSlice = {
  fromPerson: string;
  toPerson: string;
  amountCents: number;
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
    if (
      customOtherCents == null ||
      !Number.isInteger(customOtherCents) ||
      customOtherCents < 0 ||
      customOtherCents > amountCents
    ) {
      throw new Error("That share doesn't fit the total.");
    }
    other = customOtherCents;
  }
  return [
    { personId: payerId, shareCents: amountCents - other },
    { personId: otherId, shareCents: other },
  ];
}

export function inferMode(amountCents: number, otherShareCents: number): SplitMode {
  if (otherShareCents === 0) return "mine";
  if (otherShareCents === Math.floor(amountCents / 2)) return "even";
  return "custom";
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
    // Paying someone reduces what you owe them. A positive balance means you are owed.
    balances[settlement.fromPerson] =
      (balances[settlement.fromPerson] ?? 0) + settlement.amountCents;
    balances[settlement.toPerson] = (balances[settlement.toPerson] ?? 0) - settlement.amountCents;
  }
  return balances;
}

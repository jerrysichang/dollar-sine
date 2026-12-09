import { dateInRange, isCurrency, MAX_MAJOR, minorExponent, type Currency } from "./money";

export type ExpenseInput = {
  description: string;
  amountMinor: number;
  currency: Currency;
  paidBy: string;
  otherShareMinor: number;
  spentOn: string;
};

export function parseExpenseInput(
  body: unknown,
): { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "That expense is incomplete." };
  const input = body as {
    description?: unknown;
    amountMinor?: unknown;
    currency?: unknown;
    paidBy?: unknown;
    otherShareMinor?: unknown;
    spentOn?: unknown;
  };

  const description = typeof input.description === "string" ? input.description.trim() : "";
  const currency = typeof input.currency === "string" ? input.currency : "";
  const paidBy = typeof input.paidBy === "string" ? input.paidBy : "";
  const spentOn = typeof input.spentOn === "string" ? input.spentOn : "";
  const amountMinor = input.amountMinor;
  const otherShareMinor = input.otherShareMinor;

  if (description.length < 1 || description.length > 80) {
    return { ok: false, error: "Name the expense in a few words." };
  }
  if (!isCurrency(currency)) return { ok: false, error: "Choose a currency." };
  if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor) || amountMinor <= 0) {
    return { ok: false, error: "Enter an amount." };
  }
  if (amountMinor / 10 ** minorExponent(currency) > MAX_MAJOR) {
    return { ok: false, error: "Enter an amount up to 250,000." };
  }
  if (
    typeof otherShareMinor !== "number" ||
    !Number.isInteger(otherShareMinor) ||
    otherShareMinor < 0 ||
    otherShareMinor > amountMinor
  ) {
    return { ok: false, error: "That share doesn't fit the total." };
  }
  if (otherShareMinor === 0) {
    return { ok: false, error: "Give the other person part of this expense." };
  }
  if (!dateInRange(spentOn)) return { ok: false, error: "Choose a real date." };
  if (!paidBy) return { ok: false, error: "Choose who paid." };

  return {
    ok: true,
    value: { description, amountMinor, currency, paidBy, otherShareMinor, spentOn },
  };
}

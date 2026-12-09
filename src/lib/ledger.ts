import { NextRequest } from "next/server";
import { hashToken, SESSION_COOKIE } from "./auth";
import { sql, transaction, type Query } from "./db";
import { computeBalancesByCurrency, type Share } from "./split";

export type Person = { id: string; name: string; sortOrder: number };

type PersonRow = { id: string; name: string; sort_order: number };
type HouseholdRow = {
  password_hash: string;
  currency: string;
  failed_logins: number;
  locked_until: Date | string | null;
};
type ExpenseRow = {
  id: string;
  description: string;
  amount_cents: number;
  currency: string;
  paid_by: string;
  category: string;
  spent_on: string;
  note: string | null;
  created_at: Date | string;
};
type ShareRow = { expense_id: string; person_id: string; share_cents: number };
type SettlementRow = {
  id: string;
  from_person: string;
  to_person: string;
  amount_cents: number;
  currency: string;
  settled_on: string;
  note: string | null;
  created_at: Date | string;
};

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function asDate(value: Date | string | null): Date | null {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

export function mapPerson(row: PersonRow): Person {
  return { id: row.id, name: row.name, sortOrder: row.sort_order };
}

export async function getHousehold(query: Query = sql): Promise<HouseholdRow | null> {
  const rows = await query<HouseholdRow>(
    "select password_hash, currency, failed_logins, locked_until from household where id = 1",
  );
  return rows[0] ?? null;
}

export async function listPeople(query: Query = sql): Promise<Person[]> {
  const rows = await query<PersonRow>(
    "select id, name, sort_order from people order by sort_order asc",
  );
  return rows.map(mapPerson);
}

export async function currentPerson(request: NextRequest): Promise<Person | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await sql<PersonRow & { expires_at: Date | string }>(
    `select p.id, p.name, p.sort_order, s.expires_at
     from sessions s
     join people p on p.id = s.person_id
     where s.token_hash = $1`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row) return null;
  const expires = asDate(row.expires_at);
  if (!expires || expires.getTime() <= Date.now()) {
    await sql("delete from sessions where token_hash = $1", [hashToken(token)]);
    return null;
  }
  return mapPerson(row);
}

export async function loadLedger(me: Person, query: Query = sql) {
  const peopleQuery = () => listPeople(query);
  const householdQuery = () => getHousehold(query);
  const expensesQuery = () =>
    query<ExpenseRow>(
      `select id, description, amount_cents, currency, paid_by, category, spent_on, note, created_at
       from expenses
       order by spent_on desc, created_at desc
       limit 400`,
    );
  const sharesQuery = () => query<ShareRow>("select expense_id, person_id, share_cents from shares");
  const settlementsQuery = () =>
    query<SettlementRow>(
      `select id, from_person, to_person, amount_cents, currency, settled_on, note, created_at
       from settlements
       order by settled_on desc, created_at desc
       limit 400`,
    );
  const balanceQuery = () =>
    query<{ from_person: string; to_person: string; amount_cents: number; currency: string }>(
      "select from_person, to_person, amount_cents, currency from settlements",
    );

  const [people, household, expenses, shares, settlements, balanceSettlements] =
    query === sql
      ? await Promise.all([
          peopleQuery(),
          householdQuery(),
          expensesQuery(),
          sharesQuery(),
          settlementsQuery(),
          balanceQuery(),
        ])
      : [
          await peopleQuery(),
          await householdQuery(),
          await expensesQuery(),
          await sharesQuery(),
          await settlementsQuery(),
          await balanceQuery(),
        ];

  const sharesByExpense = new Map<string, Share[]>();
  for (const share of shares) {
    const list = sharesByExpense.get(share.expense_id) ?? [];
    list.push({ personId: share.person_id, shareCents: Number(share.share_cents) });
    sharesByExpense.set(share.expense_id, list);
  }

  const expenseModels = expenses.map((expense) => ({
    id: expense.id,
    description: expense.description,
    amountCents: Number(expense.amount_cents),
    currency: expense.currency,
    paidBy: expense.paid_by,
    category: expense.category,
    spentOn: String(expense.spent_on).slice(0, 10),
    note: expense.note,
    createdAt: asIso(expense.created_at),
    shares: sharesByExpense.get(expense.id) ?? [],
  }));

  const settlementModels = settlements.map((settlement) => ({
    id: settlement.id,
    fromPerson: settlement.from_person,
    toPerson: settlement.to_person,
    amountCents: Number(settlement.amount_cents),
    currency: settlement.currency,
    settledOn: String(settlement.settled_on).slice(0, 10),
    note: settlement.note,
    createdAt: asIso(settlement.created_at),
  }));

  const allExpenseRows = await query<{
    paid_by: string;
    amount_cents: number;
    currency: string;
    id: string;
  }>("select id, paid_by, amount_cents, currency from expenses");
  const balances = computeBalancesByCurrency(
    people.map((person) => person.id),
    allExpenseRows.map((expense) => ({
      paidBy: expense.paid_by,
      amountCents: Number(expense.amount_cents),
      currency: expense.currency,
      shares: sharesByExpense.get(expense.id) ?? [],
    })),
    balanceSettlements.map((settlement) => ({
      fromPerson: settlement.from_person,
      toPerson: settlement.to_person,
      amountCents: Number(settlement.amount_cents),
      currency: settlement.currency,
    })),
  );

  return {
    me,
    people,
    currency: household?.currency ?? "USD",
    expenses: expenseModels,
    settlements: settlementModels,
    balances,
  };
}

export async function recordFailure(locked: boolean) {
  if (locked) {
    await sql(
      `update household
       set failed_logins = failed_logins + 1,
           locked_until = now() + interval '15 minutes'
       where id = 1`,
    );
    return;
  }
  await sql("update household set failed_logins = failed_logins + 1 where id = 1", []);
}

export async function clearFailures() {
  await sql("update household set failed_logins = 0, locked_until = null where id = 1");
}

export function lockActive(row: { failed_logins: number; locked_until: Date | string | null }): boolean {
  const until = asDate(row.locked_until);
  return row.failed_logins >= 8 && !!until && until.getTime() > Date.now();
}

export { transaction };

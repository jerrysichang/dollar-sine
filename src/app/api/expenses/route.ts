import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { transaction } from "@/lib/db";
import { parseExpenseInput } from "@/lib/expense";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople } from "@/lib/ledger";
import { ensureBaseline, saveLedgerSnapshot } from "@/lib/snapshots";
import { buildSharesFromOther } from "@/lib/split";

export async function POST(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to add an expense.", 401);

    const parsed = parseExpenseInput(await readJson(request));
    if (!parsed.ok) return fail(parsed.error, 400);
    const input = parsed.value;

    const people = await listPeople();
    if (people.length !== 2) return fail("The household isn't ready.", 409);
    const payer = people.find((person) => person.id === input.paidBy);
    const other = people.find((person) => person.id !== input.paidBy);
    if (!payer || !other) return fail("Choose who paid.", 400);

    let shares;
    try {
      shares = buildSharesFromOther(input.amountMinor, payer.id, other.id, input.otherShareMinor);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "That share doesn't fit.", 400);
    }

    const id = randomUUID();
    await transaction(async (query) => {
      await ensureBaseline(query, me);
      await query(
        `insert into expenses
         (id, description, amount_cents, currency, paid_by, category, spent_on, note, created_by)
         values ($1, $2, $3, $4, $5, 'Other', $6, null, $7)`,
        [id, input.description, input.amountMinor, input.currency, payer.id, input.spentOn, me.id],
      );
      for (const share of shares) {
        await query(
          "insert into shares (expense_id, person_id, share_cents) values ($1, $2, $3)",
          [id, share.personId, share.shareCents],
        );
      }
      await saveLedgerSnapshot(query, me, `Added ${input.description}`);
    });

    return json({ id }, 201);
  } catch (error) {
    logServerError(error);
    return fail("Couldn't save that expense.", 500);
  }
}

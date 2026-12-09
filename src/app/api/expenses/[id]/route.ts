import { NextRequest } from "next/server";
import { sql, transaction } from "@/lib/db";
import { parseExpenseInput } from "@/lib/expense";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople } from "@/lib/ledger";
import { ensureBaseline, saveLedgerSnapshot } from "@/lib/snapshots";
import { buildSharesFromOther } from "@/lib/split";

type RouteContext = { params: Promise<{ id: string }> };

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to edit an expense.", 401);
    const { id } = await context.params;
    if (!isUuid(id)) return fail("That expense isn't here.", 404);

    const existing = await sql<{ id: string }>("select id from expenses where id = $1", [id]);
    if (!existing[0]) return fail("That expense isn't here.", 404);

    const parsed = parseExpenseInput(await readJson(request));
    if (!parsed.ok) return fail(parsed.error, 400);
    const input = parsed.value;

    const people = await listPeople();
    const payer = people.find((person) => person.id === input.paidBy);
    const other = people.find((person) => person.id !== input.paidBy);
    if (!payer || !other) return fail("Choose who paid.", 400);

    let shares;
    try {
      shares = buildSharesFromOther(input.amountMinor, payer.id, other.id, input.otherShareMinor);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "That share doesn't fit.", 400);
    }

    await transaction(async (query) => {
      await ensureBaseline(query, me);
      await query(
        `update expenses
         set description = $2, amount_cents = $3, currency = $4, paid_by = $5, spent_on = $6
         where id = $1`,
        [id, input.description, input.amountMinor, input.currency, payer.id, input.spentOn],
      );
      await query("delete from shares where expense_id = $1", [id]);
      for (const share of shares) {
        await query(
          "insert into shares (expense_id, person_id, share_cents) values ($1, $2, $3)",
          [id, share.personId, share.shareCents],
        );
      }
      await saveLedgerSnapshot(query, me, `Edited ${input.description}`);
    });

    return json({ id });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't update that expense.", 500);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to remove an expense.", 401);
    const { id } = await context.params;
    if (!isUuid(id)) return fail("That expense isn't here.", 404);
    const existing = await sql<{ id: string; description: string }>(
      "select id, description from expenses where id = $1",
      [id],
    );
    const description = existing[0]?.description;
    if (!description) return fail("That expense isn't here.", 404);
    await transaction(async (query) => {
      await ensureBaseline(query, me);
      const removed = await query<{ id: string }>("delete from expenses where id = $1 returning id", [id]);
      if (!removed[0]) {
        const missing = new Error("That expense isn't here.");
        missing.name = "MissingRecord";
        throw missing;
      }
      await saveLedgerSnapshot(query, me, `Removed ${description}`);
    });
    return json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.name === "MissingRecord") {
      return fail("That expense isn't here.", 404);
    }
    logServerError(error);
    return fail("Couldn't remove that expense.", 500);
  }
}

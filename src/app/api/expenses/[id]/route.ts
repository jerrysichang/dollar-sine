import { NextRequest } from "next/server";
import { transaction } from "@/lib/db";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople } from "@/lib/ledger";
import { dateInRange, isCategory, MAX_CENTS } from "@/lib/money";
import { buildShares, type SplitMode } from "@/lib/split";
import { sql } from "@/lib/db";

const MODES = new Set<SplitMode>(["even", "mine", "custom"]);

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

    const body = await readJson(request);
    if (!body || typeof body !== "object") return fail("That expense is incomplete.", 400);
    const input = body as {
      description?: unknown;
      amountCents?: unknown;
      paidBy?: unknown;
      mode?: unknown;
      otherShareCents?: unknown;
      category?: unknown;
      spentOn?: unknown;
      note?: unknown;
    };

    const description = typeof input.description === "string" ? input.description.trim() : "";
    const note = typeof input.note === "string" ? input.note.trim() : "";
    const paidBy = typeof input.paidBy === "string" ? input.paidBy : "";
    const category = typeof input.category === "string" ? input.category : "";
    const spentOn = typeof input.spentOn === "string" ? input.spentOn : "";
    const mode = input.mode;
    const amountCents = input.amountCents;

    if (description.length < 1 || description.length > 80) {
      return fail("Name the expense in a few words.", 400);
    }
    if (note.length > 200) return fail("Keep the note under 200 characters.", 400);
    if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents <= 0 || amountCents > MAX_CENTS) {
      return fail("Enter an amount up to 250,000.", 400);
    }
    if (typeof mode !== "string" || !MODES.has(mode as SplitMode)) {
      return fail("Choose how to split it.", 400);
    }
    if (!isCategory(category)) return fail("Choose a category.", 400);
    if (!dateInRange(spentOn)) return fail("Choose a real date.", 400);

    const people = await listPeople();
    const payer = people.find((person) => person.id === paidBy);
    const other = people.find((person) => person.id !== paidBy);
    if (!payer || !other) return fail("Choose who paid.", 400);

    let shares;
    try {
      shares = buildShares(
        amountCents,
        payer.id,
        other.id,
        mode as SplitMode,
        typeof input.otherShareCents === "number" ? input.otherShareCents : undefined,
      );
    } catch (error) {
      return fail(error instanceof Error ? error.message : "That share doesn't fit.", 400);
    }

    await transaction(async (query) => {
      await query(
        `update expenses
         set description = $2, amount_cents = $3, paid_by = $4, category = $5, spent_on = $6, note = $7
         where id = $1`,
        [id, description, amountCents, payer.id, category, spentOn, note || null],
      );
      await query("delete from shares where expense_id = $1", [id]);
      for (const share of shares) {
        await query(
          "insert into shares (expense_id, person_id, share_cents) values ($1, $2, $3)",
          [id, share.personId, share.shareCents],
        );
      }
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
    const removed = await sql<{ id: string }>("delete from expenses where id = $1 returning id", [id]);
    if (!removed[0]) return fail("That expense isn't here.", 404);
    return json({ ok: true });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't remove that expense.", 500);
  }
}

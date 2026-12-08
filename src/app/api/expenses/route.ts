import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { transaction } from "@/lib/db";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople } from "@/lib/ledger";
import { dateInRange, isCategory, MAX_CENTS } from "@/lib/money";
import { buildShares, type SplitMode } from "@/lib/split";

const MODES = new Set<SplitMode>(["even", "mine", "custom"]);

export async function POST(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to add an expense.", 401);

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
    const otherShareCents = input.otherShareCents;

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
    if (people.length !== 2) return fail("The household isn't ready.", 409);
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
        typeof otherShareCents === "number" ? otherShareCents : undefined,
      );
    } catch (error) {
      return fail(error instanceof Error ? error.message : "That share doesn't fit.", 400);
    }

    const id = randomUUID();
    await transaction(async (query) => {
      await query(
        `insert into expenses
         (id, description, amount_cents, paid_by, category, spent_on, note, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, description, amountCents, payer.id, category, spentOn, note || null, me.id],
      );
      for (const share of shares) {
        await query(
          "insert into shares (expense_id, person_id, share_cents) values ($1, $2, $3)",
          [id, share.personId, share.shareCents],
        );
      }
    });

    return json({ id }, 201);
  } catch (error) {
    logServerError(error);
    return fail("Couldn't save that expense.", 500);
  }
}

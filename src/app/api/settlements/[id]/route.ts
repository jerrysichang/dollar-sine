import { NextRequest } from "next/server";
import { sql, transaction } from "@/lib/db";
import { fail, json, logServerError, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople } from "@/lib/ledger";
import { ensureBaseline, saveLedgerSnapshot } from "@/lib/snapshots";

type RouteContext = { params: Promise<{ id: string }> };

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to undo a payment.", 401);
    const { id } = await context.params;
    if (!isUuid(id)) return fail("That payment isn't here.", 404);
    const existing = await sql<{ from_person: string; to_person: string }>(
      "select from_person, to_person from settlements where id = $1",
      [id],
    );
    if (!existing[0]) return fail("That payment isn't here.", 404);
    const people = await listPeople();
    const fromName = people.find((person) => person.id === existing[0].from_person)?.name ?? "Someone";
    const toName = people.find((person) => person.id === existing[0].to_person)?.name ?? "Someone";
    await transaction(async (query) => {
      await ensureBaseline(query, me);
      const removed = await query<{ id: string }>(
        "delete from settlements where id = $1 returning id",
        [id],
      );
      if (!removed[0]) {
        const missing = new Error("That payment isn't here.");
        missing.name = "MissingRecord";
        throw missing;
      }
      await saveLedgerSnapshot(query, me, `Removed ${fromName}'s payment to ${toName}`);
    });
    return json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.name === "MissingRecord") {
      return fail("That payment isn't here.", 404);
    }
    logServerError(error);
    return fail("Couldn't undo that payment.", 500);
  }
}

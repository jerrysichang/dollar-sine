import { NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { fail, json, logServerError, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson } from "@/lib/ledger";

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
    const removed = await sql<{ id: string }>(
      "delete from settlements where id = $1 returning id",
      [id],
    );
    if (!removed[0]) return fail("That payment isn't here.", 404);
    return json({ ok: true });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't undo that payment.", 500);
  }
}

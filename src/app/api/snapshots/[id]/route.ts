import { NextRequest } from "next/server";
import { fail, json, logServerError } from "@/lib/http";
import { currentPerson } from "@/lib/ledger";
import { readSnapshot } from "@/lib/snapshots";

type RouteContext = { params: Promise<{ id: string }> };

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to see a saved state.", 401);
    const { id } = await context.params;
    if (!isUuid(id)) return fail("That saved state isn't here.", 404);
    const snapshot = await readSnapshot(id, me);
    if (!snapshot) return fail("That saved state isn't here.", 404);
    return json({ snapshot });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't open that saved state.", 500);
  }
}

import { NextRequest } from "next/server";
import { fail, json, logServerError } from "@/lib/http";
import { currentPerson, loadLedger } from "@/lib/ledger";

export async function GET(request: NextRequest) {
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to see the tab.", 401);
    return json(await loadLedger(me));
  } catch (error) {
    logServerError(error);
    return fail("Couldn't load expenses.", 500);
  }
}

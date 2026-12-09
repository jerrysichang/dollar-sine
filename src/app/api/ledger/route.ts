import { NextRequest } from "next/server";
import { fail, json, logServerError } from "@/lib/http";
import { currentPerson, loadLedger } from "@/lib/ledger";
import { latestSnapshotLabel } from "@/lib/snapshots";

export async function GET(request: NextRequest) {
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to see the tab.", 401);
    const ledger = await loadLedger(me);
    return json({ ...ledger, savedAs: await latestSnapshotLabel() });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't load expenses.", 500);
  }
}

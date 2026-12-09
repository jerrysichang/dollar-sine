import { NextRequest } from "next/server";
import { fail, json, logServerError } from "@/lib/http";
import { currentPerson } from "@/lib/ledger";
import { listSnapshots } from "@/lib/snapshots";

export async function GET(request: NextRequest) {
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to see saved states.", 401);
    return json({ snapshots: await listSnapshots(me) });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't load saved states.", 500);
  }
}

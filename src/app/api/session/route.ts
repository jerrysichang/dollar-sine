import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import {
  hashToken,
  newToken,
  sessionExpiry,
  verifyPassword,
} from "@/lib/auth";
import { sql } from "@/lib/db";
import {
  clearSessionCookie,
  fail,
  json,
  logServerError,
  readJson,
  rejectsCrossSiteWrite,
  setSessionCookie,
} from "@/lib/http";
import {
  clearFailures,
  currentPerson,
  getHousehold,
  listPeople,
  lockActive,
  recordFailure,
} from "@/lib/ledger";

export async function GET(request: NextRequest) {
  try {
    const household = await getHousehold();
    if (!household) return json({ setup: false });
    const people = await listPeople();
    const me = await currentPerson(request);
    return json({
      setup: true,
      currency: household.currency,
      people,
      me,
    });
  } catch (error) {
    logServerError(error);
    return fail("Couldn't open the household.", 500);
  }
}

export async function POST(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const body = await readJson(request);
    if (!body || typeof body !== "object") return fail("Enter your password.", 400);
    const { personId, password } = body as { personId?: unknown; password?: unknown };
    if (typeof personId !== "string" || typeof password !== "string") {
      return fail("Choose who you are and enter the password.", 400);
    }

    const household = await getHousehold();
    if (!household) return fail("Set up the household first.", 409);
    if (lockActive(household)) {
      return fail("Too many tries. Wait a few minutes, then try again.", 429);
    }

    const people = await listPeople();
    const person = people.find((item) => item.id === personId);
    if (!person) return fail("Choose who you are.", 400);

    const matches = await verifyPassword(password, household.password_hash);
    if (!matches) {
      await recordFailure(household.failed_logins + 1 >= 8);
      return fail("That password doesn't match.", 401);
    }

    await clearFailures();
    const token = newToken();
    await sql(
      "insert into sessions (id, person_id, token_hash, expires_at) values ($1, $2, $3, $4)",
      [randomUUID(), person.id, hashToken(token), sessionExpiry().toISOString()],
    );
    const response = json({ me: person });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    logServerError(error);
    return fail("Couldn't sign you in.", 500);
  }
}

export async function DELETE(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const token = request.cookies.get("expenses_session")?.value;
    if (token) await sql("delete from sessions where token_hash = $1", [hashToken(token)]);
    const response = json({ ok: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    logServerError(error);
    return fail("Couldn't sign you out.", 500);
  }
}

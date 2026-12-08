import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { hashPassword, hashToken, newToken, sessionExpiry } from "@/lib/auth";
import { sql } from "@/lib/db";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite, setSessionCookie } from "@/lib/http";
import { getHousehold, listPeople, mapPerson } from "@/lib/ledger";
import { isCurrency } from "@/lib/money";

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 24) return null;
  return name;
}

export async function POST(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    if (await getHousehold()) return fail("This household is already set up.", 409);

    const body = await readJson(request);
    if (!body || typeof body !== "object") return fail("Fill in both names and a password.", 400);
    const input = body as {
      yourName?: unknown;
      theirName?: unknown;
      password?: unknown;
      currency?: unknown;
    };
    const yourName = cleanName(input.yourName);
    const theirName = cleanName(input.theirName);
    const password = typeof input.password === "string" ? input.password : "";
    const currency = typeof input.currency === "string" ? input.currency : "USD";

    if (!yourName || !theirName) return fail("Use names up to 24 characters.", 400);
    if (yourName.toLowerCase() === theirName.toLowerCase()) {
      return fail("The two names need to be different.", 400);
    }
    if (password.length < 8 || password.length > 128) {
      return fail("Use a password of at least 8 characters.", 400);
    }
    if (!isCurrency(currency)) return fail("Choose a currency.", 400);

    const yourId = randomUUID();
    const theirId = randomUUID();
    const passwordHash = await hashPassword(password);
    const token = newToken();

    let created = false;
    try {
      await sql("insert into household (id, password_hash, currency) values (1, $1, $2)", [
        passwordHash,
        currency,
      ]);
      created = true;
      await sql(
        "insert into people (id, name, sort_order) values ($1, $2, 0), ($3, $4, 1)",
        [yourId, yourName, theirId, theirName],
      );
      await sql(
        "insert into sessions (id, person_id, token_hash, expires_at) values ($1, $2, $3, $4)",
        [randomUUID(), yourId, hashToken(token), sessionExpiry().toISOString()],
      );
    } catch (error) {
      if (created) {
        await sql("delete from sessions");
        await sql("delete from people");
        await sql("delete from household where id = 1");
        throw error;
      }
      const message = error instanceof Error ? error.message : "";
      if (/duplicate key|unique constraint/i.test(message)) {
        return fail("This household is already set up.", 409);
      }
      throw error;
    }

    const people = await listPeople();
    const me = people.find((person) => person.id === yourId) ?? mapPerson({
      id: yourId,
      name: yourName,
      sort_order: 0,
    });
    const response = json({ me, people, currency });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    logServerError(error);
    return fail("Couldn't create the household.", 500);
  }
}

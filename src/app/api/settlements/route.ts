import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { fail, json, logServerError, readJson, rejectsCrossSiteWrite } from "@/lib/http";
import { currentPerson, listPeople, loadLedger } from "@/lib/ledger";
import { dateInRange, isCurrency, MAX_MAJOR, minorExponent } from "@/lib/money";

export async function POST(request: NextRequest) {
  if (rejectsCrossSiteWrite(request)) return fail("That request was refused.", 403);
  try {
    const me = await currentPerson(request);
    if (!me) return fail("Sign in to record a payment.", 401);

    const body = await readJson(request);
    if (!body || typeof body !== "object") return fail("That payment is incomplete.", 400);
    const input = body as { amountMinor?: unknown; currency?: unknown; settledOn?: unknown };
    const amountMinor = input.amountMinor;
    const currency = typeof input.currency === "string" ? input.currency : "";
    const settledOn = typeof input.settledOn === "string" ? input.settledOn : "";

    if (!isCurrency(currency)) return fail("Choose a currency.", 400);
    if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor) || amountMinor <= 0) {
      return fail("Enter how much was paid.", 400);
    }
    if (amountMinor / 10 ** minorExponent(currency) > MAX_MAJOR) {
      return fail("Enter an amount up to 250,000.", 400);
    }
    if (!dateInRange(settledOn)) return fail("Choose a real date.", 400);

    const ledger = await loadLedger(me);
    const mine = ledger.balances[currency]?.[me.id] ?? 0;
    if (mine === 0) return fail("Nothing to settle in that currency.", 400);
    if (amountMinor > Math.abs(mine)) return fail("That's more than the balance.", 400);

    const people = await listPeople();
    const other = people.find((person) => person.id !== me.id);
    if (!other) return fail("The household isn't ready.", 409);

    const fromPerson = mine < 0 ? me.id : other.id;
    const toPerson = mine < 0 ? other.id : me.id;
    const id = randomUUID();
    await sql(
      `insert into settlements
       (id, from_person, to_person, amount_cents, currency, settled_on, note, created_by)
       values ($1, $2, $3, $4, $5, $6, null, $7)`,
      [id, fromPerson, toPerson, amountMinor, currency, settledOn, me.id],
    );
    return json({ id }, 201);
  } catch (error) {
    logServerError(error);
    return fail("Couldn't record that payment.", 500);
  }
}

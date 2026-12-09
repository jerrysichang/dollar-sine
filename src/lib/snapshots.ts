import { randomUUID } from "node:crypto";
import type { Query } from "./db";
import { sql } from "./db";
import { loadLedger, type Person } from "./ledger";

export type SnapshotSummary = {
  id: string;
  summary: string;
  createdAt: string;
  personName: string;
};

const BASELINE = "Saved the current tab";

function asIso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function parseStored(value: unknown): Record<string, unknown> {
  const parsed = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Saved state is unreadable.");
  }
  const ledger = parsed as Record<string, unknown>;
  if (!Array.isArray(ledger.people) || !Array.isArray(ledger.expenses) || !Array.isArray(ledger.settlements)) {
    throw new Error("Saved state is unreadable.");
  }
  return ledger;
}

export async function saveLedgerSnapshot(query: Query, me: Person, summary: string) {
  const ledger = await loadLedger(me, query);
  const body: Record<string, unknown> = { ...ledger };
  delete body.me;
  await query(
    `insert into ledger_snapshots (id, person_id, summary, ledger)
     values ($1, $2, $3, $4::jsonb)`,
    [randomUUID(), me.id, summary.slice(0, 160), JSON.stringify(body)],
  );
}

export async function ensureBaseline(query: Query, me: Person) {
  const rows = await query<{ n: string }>("select count(*)::text as n from ledger_snapshots");
  if (Number(rows[0]?.n ?? 0) === 0) await saveLedgerSnapshot(query, me, BASELINE);
}

export async function latestSnapshotLabel(): Promise<{ summary: string; createdAt: string } | null> {
  const rows = await sql<{ summary: string; created_at: Date | string }>(
    "select summary, created_at from ledger_snapshots order by created_at desc limit 1",
  );
  const row = rows[0];
  if (!row) return null;
  return { summary: row.summary, createdAt: asIso(row.created_at) };
}

export async function listSnapshots(me: Person): Promise<SnapshotSummary[]> {
  await ensureBaseline(sql, me);
  const rows = await sql<{
    id: string;
    summary: string;
    created_at: Date | string;
    person_name: string;
  }>(
    `select s.id, s.summary, s.created_at, p.name as person_name
     from ledger_snapshots s
     join people p on p.id = s.person_id
     order by s.created_at desc
     limit 100`,
  );
  return rows.map((row) => ({
    id: row.id,
    summary: row.summary,
    createdAt: asIso(row.created_at),
    personName: row.person_name,
  }));
}

export async function readSnapshot(id: string, me: Person) {
  const rows = await sql<{
    id: string;
    summary: string;
    created_at: Date | string;
    person_name: string;
    ledger: unknown;
  }>(
    `select s.id, s.summary, s.created_at, s.ledger, p.name as person_name
     from ledger_snapshots s
     join people p on p.id = s.person_id
     where s.id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    summary: row.summary,
    createdAt: asIso(row.created_at),
    personName: row.person_name,
    ledger: { ...parseStored(row.ledger), me },
  };
}

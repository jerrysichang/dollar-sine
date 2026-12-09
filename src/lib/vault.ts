import { getApps, initializeApp } from "firebase/app";
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  runTransaction,
  type Firestore,
} from "firebase/firestore";
import { buildSharesFromOther, computeBalancesByCurrency } from "@/lib/split";
import { parseExpenseInput, type ExpenseInput } from "@/lib/expense";
import { dateInRange, isCurrency, MAX_MAJOR, minorExponent } from "@/lib/money";

const firebaseConfig = {
  apiKey: "AIzaSyDsJJBwUiwAi2WXzVjJaIYS0JceOrro274",
  authDomain: "e9-fcdaf.firebaseapp.com",
  projectId: "e9-fcdaf",
  storageBucket: "e9-fcdaf.firebasestorage.app",
  messagingSenderId: "966233161319",
  appId: "1:966233161319:web:2c6eca55e7ad5f34b05ec2",
};

const PHRASE_KEY = "expenses-phrase";
const PERSON_KEY = "expenses-person";
const SNAPSHOT_LIMIT = 30;

export class VaultMissingError extends Error {
  constructor() {
    super("That password doesn't open a tab.");
    this.name = "VaultMissingError";
  }
}

export class VaultExistsError extends Error {
  constructor() {
    super("That password already opens a tab. Open it instead.");
    this.name = "VaultExistsError";
  }
}

export type Person = { id: string; name: string; sortOrder: number };
export type Share = { personId: string; shareCents: number };
export type Expense = {
  id: string;
  description: string;
  amountCents: number;
  currency: string;
  paidBy: string;
  spentOn: string;
  createdAt: string;
  shares: Share[];
};
export type Settlement = {
  id: string;
  fromPerson: string;
  toPerson: string;
  amountCents: number;
  currency: string;
  settledOn: string;
  createdAt: string;
};
export type Snapshot = {
  id: string;
  summary: string;
  createdAt: string;
  personName: string;
  people: Person[];
  expenses: Expense[];
  settlements: Settlement[];
};
export type Ledger = {
  me: Person;
  people: Person[];
  expenses: Expense[];
  settlements: Settlement[];
  balances: Record<string, Record<string, number>>;
  snapshots: Snapshot[];
};

export type VaultDoc = {
  kind: "expenses";
  people: Person[];
  expenses: Expense[];
  settlements: Settlement[];
  snapshots: Snapshot[];
  updatedAt: number;
};

const firebaseCache = globalThis as { expensesDb?: Firestore };
let vaultId: string | null = null;
let stopListen: (() => void) | null = null;

function firestore(): Firestore {
  if (firebaseCache.expensesDb) return firebaseCache.expensesDb;
  const app = getApps()[0] ?? initializeApp(firebaseConfig);
  try {
    firebaseCache.expensesDb = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    try {
      firebaseCache.expensesDb = getFirestore(app);
    } catch {
      firebaseCache.expensesDb = initializeFirestore(app, { localCache: memoryLocalCache() });
    }
  }
  return firebaseCache.expensesDb;
}

export function stopListening() {
  stopListen?.();
  stopListen = null;
}

export function savedPhrase(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(PHRASE_KEY) ?? "";
}

export function savedPersonId(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(PERSON_KEY) ?? "";
}

export function rememberPerson(id: string) {
  localStorage.setItem(PERSON_KEY, id);
}

export function forgetSession() {
  stopListening();
  vaultId = null;
  localStorage.removeItem(PHRASE_KEY);
  localStorage.removeItem(PERSON_KEY);
}

async function documentId(password: string): Promise<string> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode("e9-fcdaf-expenses-v1"),
      iterations: 100000,
      hash: "SHA-256",
    },
    material,
    256,
  );
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function asPeople(value: unknown): Person[] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const people = value.map((item, index) => {
    if (!item || typeof item !== "object") return null;
    const row = item as Person;
    if (typeof row.id !== "string" || typeof row.name !== "string") return null;
    return { id: row.id, name: row.name, sortOrder: typeof row.sortOrder === "number" ? row.sortOrder : index };
  });
  if (people.some((person) => !person)) return null;
  return people as Person[];
}

function asExpenses(value: unknown): Expense[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Expense => {
    if (!item || typeof item !== "object") return false;
    const row = item as Expense;
    return typeof row.id === "string" && typeof row.description === "string" && Array.isArray(row.shares);
  });
}

function asSettlements(value: unknown): Settlement[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Settlement => {
    if (!item || typeof item !== "object") return false;
    const row = item as Settlement;
    return typeof row.id === "string" && typeof row.fromPerson === "string" && typeof row.toPerson === "string";
  });
}

function asSnapshots(value: unknown): Snapshot[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Snapshot => {
    if (!item || typeof item !== "object") return false;
    const row = item as Snapshot;
    return typeof row.id === "string" && typeof row.summary === "string" && Array.isArray(row.expenses);
  });
}

function parseVault(value: unknown): VaultDoc | null {
  if (!value || typeof value !== "object") return null;
  const row = value as VaultDoc;
  if (row.kind !== "expenses") return null;
  const people = asPeople(row.people);
  if (!people) return null;
  return {
    kind: "expenses",
    people,
    expenses: asExpenses(row.expenses),
    settlements: asSettlements(row.settlements),
    snapshots: asSnapshots(row.snapshots),
    updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : Date.now(),
  };
}

export function viewLedger(body: VaultDoc, personId: string): Ledger | null {
  const me = body.people.find((person) => person.id === personId);
  if (!me) return null;
  const balances = computeBalancesByCurrency(
    body.people.map((person) => person.id),
    body.expenses,
    body.settlements,
  );
  return {
    me,
    people: body.people,
    expenses: body.expenses,
    settlements: body.settlements,
    balances,
    snapshots: body.snapshots,
  };
}

export function viewSnapshot(snapshot: Snapshot, me: Person): Ledger {
  const balances = computeBalancesByCurrency(
    snapshot.people.map((person) => person.id),
    snapshot.expenses,
    snapshot.settlements,
  );
  return {
    me,
    people: snapshot.people,
    expenses: snapshot.expenses,
    settlements: snapshot.settlements,
    balances,
    snapshots: [],
  };
}

function snapshotOf(body: VaultDoc, summary: string, person: Person): Snapshot {
  return {
    id: crypto.randomUUID(),
    summary: summary.slice(0, 160),
    createdAt: new Date().toISOString(),
    personName: person.name,
    people: body.people,
    expenses: body.expenses,
    settlements: body.settlements,
  };
}

function cleanName(value: string): string {
  const name = value.trim();
  if (name.length < 1 || name.length > 40) throw new Error("Use a name of a few words.");
  return name;
}

export async function createTab(yourName: string, theirName: string, password: string): Promise<VaultDoc> {
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const first = cleanName(yourName);
  const second = cleanName(theirName);
  if (first.toLowerCase() === second.toLowerCase()) throw new Error("The two names need to be different.");
  const id = await documentId(password);
  const people: Person[] = [
    { id: crypto.randomUUID(), name: first, sortOrder: 0 },
    { id: crypto.randomUUID(), name: second, sortOrder: 1 },
  ];
  const now = new Date().toISOString();
  const initial: VaultDoc = {
    kind: "expenses",
    people,
    expenses: [],
    settlements: [],
    snapshots: [
      {
        id: crypto.randomUUID(),
        summary: "Saved the current tab",
        createdAt: now,
        personName: first,
        people,
        expenses: [],
        settlements: [],
      },
    ],
    updatedAt: Date.now(),
  };
  const ref = doc(firestore(), "vaults", id);
  await runTransaction(firestore(), async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) throw new VaultExistsError();
    tx.set(ref, initial);
  });
  localStorage.setItem(PHRASE_KEY, password);
  localStorage.setItem(PERSON_KEY, people[0].id);
  vaultId = id;
  return initial;
}

export async function openTab(password: string): Promise<VaultDoc> {
  if (!password) throw new VaultMissingError();
  const id = await documentId(password);
  const snap = await getDoc(doc(firestore(), "vaults", id));
  if (!snap.exists()) throw new VaultMissingError();
  const parsed = parseVault(snap.data());
  if (!parsed) throw new VaultMissingError();
  localStorage.setItem(PHRASE_KEY, password);
  vaultId = id;
  return parsed;
}

export function listen(onData: (body: VaultDoc) => void, onError: (error: Error) => void) {
  if (!vaultId) return;
  stopListen?.();
  stopListen = onSnapshot(
    doc(firestore(), "vaults", vaultId),
    (snap) => {
      const parsed = snap.exists() ? parseVault(snap.data()) : null;
      if (!parsed) {
        onError(new VaultMissingError());
        return;
      }
      onData(parsed);
    },
    (error) => onError(error),
  );
}

async function commit(person: Person, apply: (current: VaultDoc) => { next: VaultDoc; summary: string }) {
  if (!vaultId) throw new Error("Open the tab first.");
  const ref = doc(firestore(), "vaults", vaultId);
  return runTransaction(firestore(), async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists() ? parseVault(snap.data()) : null;
    if (!current) throw new VaultMissingError();
    const { next, summary } = apply(current);
    next.snapshots = [snapshotOf(next, summary, person), ...current.snapshots].slice(0, SNAPSHOT_LIMIT);
    next.updatedAt = Date.now();
    tx.set(ref, next);
    return next;
  });
}

export async function reloadTab(): Promise<VaultDoc> {
  if (!vaultId) throw new Error("Open the tab first.");
  const snap = await getDocFromServer(doc(firestore(), "vaults", vaultId));
  const parsed = snap.exists() ? parseVault(snap.data()) : null;
  if (!parsed) throw new VaultMissingError();
  return parsed;
}

export async function saveExpense(person: Person, input: ExpenseInput, expenseId?: string): Promise<VaultDoc> {
  const parsed = parseExpenseInput(input);
  if (!parsed.ok) throw new Error(parsed.error);
  const value = parsed.value;
  return commit(person, (current) => {
    const other = current.people.find((item) => item.id !== value.paidBy);
    const payer = current.people.find((item) => item.id === value.paidBy);
    if (!other || !payer) throw new Error("Choose who paid.");
    if (expenseId && !current.expenses.some((item) => item.id === expenseId)) {
      throw new Error("That expense isn't here.");
    }
    const shares = buildSharesFromOther(value.amountMinor, payer.id, other.id, value.otherShareMinor);
    const expense: Expense = {
      id: expenseId ?? crypto.randomUUID(),
      description: value.description,
      amountCents: value.amountMinor,
      currency: value.currency,
      paidBy: payer.id,
      spentOn: value.spentOn,
      createdAt: current.expenses.find((item) => item.id === expenseId)?.createdAt ?? new Date().toISOString(),
      shares,
    };
    const expenses = expenseId
      ? current.expenses.map((item) => (item.id === expenseId ? expense : item))
      : [expense, ...current.expenses];
    return {
      next: { ...current, expenses },
      summary: expenseId ? `Edited ${value.description}` : `Added ${value.description}`,
    };
  });
}

export async function removeExpense(person: Person, expenseId: string): Promise<VaultDoc> {
  return commit(person, (current) => {
    const existing = current.expenses.find((item) => item.id === expenseId);
    if (!existing) throw new Error("That expense isn't here.");
    return {
      next: { ...current, expenses: current.expenses.filter((item) => item.id !== expenseId) },
      summary: `Removed ${existing.description}`,
    };
  });
}

export async function recordPayment(person: Person, amountMinor: number, currency: string): Promise<VaultDoc> {
  if (!isCurrency(currency)) throw new Error("Choose a currency.");
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) throw new Error("Enter how much was paid.");
  if (amountMinor / 10 ** minorExponent(currency) > MAX_MAJOR) throw new Error("Enter an amount up to 250,000.");
  const settledOn = new Date().toISOString().slice(0, 10);
  if (!dateInRange(settledOn)) throw new Error("Choose a real date.");
  return commit(person, (current) => {
    const balances = computeBalancesByCurrency(
      current.people.map((item) => item.id),
      current.expenses,
      current.settlements,
    );
    const mine = balances[currency]?.[person.id] ?? 0;
    if (mine === 0) throw new Error("Nothing to settle in that currency.");
    if (amountMinor > Math.abs(mine)) throw new Error("That's more than the balance.");
    const other = current.people.find((item) => item.id !== person.id);
    if (!other) throw new Error("The household isn't ready.");
    const fromPerson = mine < 0 ? person.id : other.id;
    const toPerson = mine < 0 ? other.id : person.id;
    const fromName = current.people.find((item) => item.id === fromPerson)?.name ?? "Someone";
    const toName = current.people.find((item) => item.id === toPerson)?.name ?? "Someone";
    const settlement: Settlement = {
      id: crypto.randomUUID(),
      fromPerson,
      toPerson,
      amountCents: amountMinor,
      currency,
      settledOn,
      createdAt: new Date().toISOString(),
    };
    return {
      next: { ...current, settlements: [settlement, ...current.settlements] },
      summary: `Recorded ${fromName}'s payment to ${toName}`,
    };
  });
}

export async function removePayment(person: Person, settlementId: string): Promise<VaultDoc> {
  return commit(person, (current) => {
    const existing = current.settlements.find((item) => item.id === settlementId);
    if (!existing) throw new Error("That payment isn't here.");
    const fromName = current.people.find((item) => item.id === existing.fromPerson)?.name ?? "Someone";
    const toName = current.people.find((item) => item.id === existing.toPerson)?.name ?? "Someone";
    return {
      next: { ...current, settlements: current.settlements.filter((item) => item.id !== settlementId) },
      summary: `Removed ${fromName}'s payment to ${toName}`,
    };
  });
}

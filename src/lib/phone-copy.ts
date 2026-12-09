export type PhoneCopy = {
  id: string;
  summary: string;
  createdAt: string;
  ledger: {
    me: { id: string; name: string; sortOrder: number };
    people: { id: string; name: string; sortOrder: number }[];
    expenses: unknown[];
    settlements: unknown[];
    balances: Record<string, Record<string, number>>;
    savedAs?: { summary: string; createdAt: string } | null;
  };
};

const STORAGE_KEY = "expenses-phone-copies";
const MAX_COPIES = 30;

function fingerprint(ledger: PhoneCopy["ledger"]): string {
  return JSON.stringify({
    expenses: ledger.expenses,
    settlements: ledger.settlements,
    balances: ledger.balances,
  });
}

export function readPhoneCopies(): PhoneCopy[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PhoneCopy => {
      if (!item || typeof item !== "object") return false;
      const copy = item as PhoneCopy;
      return typeof copy.id === "string" && typeof copy.createdAt === "string" && !!copy.ledger?.me;
    });
  } catch {
    return [];
  }
}

export function latestPhoneCopy(): PhoneCopy | null {
  return readPhoneCopies()[0] ?? null;
}

export function rememberPhoneCopy(ledger: PhoneCopy["ledger"]) {
  if (typeof window === "undefined") return;
  const summary = ledger.savedAs?.summary || "Latest tab";
  const stored = { ...ledger, savedAs: undefined };
  const copies = readPhoneCopies();
  if (copies[0] && fingerprint(copies[0].ledger) === fingerprint(stored)) return;
  const next: PhoneCopy[] = [
    {
      id: crypto.randomUUID(),
      summary,
      createdAt: new Date().toISOString(),
      ledger: stored,
    },
    ...copies,
  ].slice(0, MAX_COPIES);
  while (next.length > 0) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return;
    } catch {
      next.pop();
    }
  }
}

"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { ChevronRight, Menu, Moon, Plus, Receipt, Search, Sun, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CURRENCIES,
  currencyName,
  formatMoney,
  formatSigned,
  isCurrency,
  minorExponent,
  minorToInput,
  parseMinor,
  todayIso,
  type Currency,
} from "@/lib/money";
import { expenseEffect, settlementEffect, sharesFromPercent } from "@/lib/split";

type Person = { id: string; name: string; sortOrder: number };
type Share = { personId: string; shareCents: number };
type Expense = {
  id: string;
  description: string;
  amountCents: number;
  currency: string;
  paidBy: string;
  spentOn: string;
  createdAt: string;
  shares: Share[];
};
type Settlement = {
  id: string;
  fromPerson: string;
  toPerson: string;
  amountCents: number;
  currency: string;
  settledOn: string;
  createdAt: string;
};
type Ledger = {
  me: Person;
  people: Person[];
  expenses: Expense[];
  settlements: Settlement[];
  balances: Record<string, Record<string, number>>;
};
type Session =
  | { status: "loading" }
  | { status: "error" }
  | { status: "setup" }
  | { status: "login"; people: Person[] }
  | { status: "ready"; ledger: Ledger };

type Draft = {
  id?: string;
  description: string;
  amount: string;
  currency: Currency;
  paidBy: string;
  percent: number;
  spentOn: string;
};

type OpenBalance = { currency: string; mine: number };

const fieldClass =
  "h-12 rounded-[8px] border border-[var(--field-border)] bg-[var(--field)] px-3 text-base font-medium leading-5 text-foreground shadow-[var(--shadow-inset)] md:text-base";
const buttonClass =
  "welm-rim h-12 rounded-full border! border-[var(--button-border)]! bg-[var(--button-fill)]! px-6 text-sm! font-medium text-foreground! shadow-[var(--shadow-button)] hover:bg-[var(--button-fill)]! active:bg-[var(--button-press)]! disabled:shadow-none";
const iconButtonClass =
  "welm-rim size-12 rounded-full border! border-[var(--button-border)]! bg-[var(--button-fill)]! text-foreground! shadow-[var(--shadow-button)] hover:bg-[var(--button-fill)]! active:bg-[var(--button-press)]! disabled:shadow-none";
const fabClass =
  "welm-rim welm-floating size-12 rounded-full border! border-[var(--button-border)]! bg-[var(--button-fill)]! text-foreground! shadow-[var(--shadow-heavy)] hover:bg-[var(--button-fill)]! active:bg-[var(--button-press)]!";
const cardClass =
  "welm-rim welm-faint rounded-[16px] border border-[var(--card-border)]! bg-card shadow-[var(--shadow-button)] dark:shadow-none";
const sheetClass =
  "welm-rim welm-faint welm-sheet top-auto bottom-0 left-0 flex max-h-[min(92dvh,760px)] w-full max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-t-[32px] rounded-b-none border border-[var(--card-border)] bg-card p-5 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[32px]";

const themeListeners = new Set<() => void>();

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

function readDark() {
  return document.documentElement.classList.contains("dark");
}

function toggleThemeStore() {
  const next = !document.documentElement.classList.contains("dark");
  document.documentElement.classList.toggle("dark", next);
  localStorage.setItem("expenses-theme", next ? "dark" : "light");
  themeListeners.forEach((listener) => listener());
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function dayLabel(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  const month = date.toLocaleDateString("en-GB", { month: "short" });
  return `${date.getDate()} ${month} ${date.getFullYear()}`;
}

function orderedPeople(people: Person[]): Person[] {
  return [...people].sort((a, b) => a.sortOrder - b.sortOrder);
}

function blankDraft(paidBy: string): Draft {
  return {
    description: "",
    amount: "",
    currency: "USD",
    paidBy,
    percent: 50,
    spentOn: todayIso(),
  };
}

function draftFrom(expense: Expense, people: Person[]): Draft {
  const first = orderedPeople(people)[0];
  const share = expense.shares.find((item) => item.personId === first?.id)?.shareCents ?? 0;
  const percent = expense.amountCents === 0 ? 50 : Math.round((share * 100) / expense.amountCents);
  const currency = isCurrency(expense.currency) ? expense.currency : "USD";
  return {
    id: expense.id,
    description: expense.description,
    amount: minorToInput(expense.amountCents, currency),
    currency,
    paidBy: expense.paidBy,
    percent: Math.max(0, Math.min(100, percent)),
    spentOn: expense.spentOn,
  };
}

function openBalances(ledger: Ledger): OpenBalance[] {
  return Object.entries(ledger.balances)
    .map(([currency, byPerson]) => ({ currency, mine: byPerson[ledger.me.id] ?? 0 }))
    .filter((row) => row.mine !== 0)
    .sort((a, b) => {
      const aMajor = Math.abs(a.mine) / 10 ** minorExponent(a.currency);
      const bMajor = Math.abs(b.mine) / 10 ** minorExponent(b.currency);
      return bMajor - aMajor;
    });
}

function balanceParts(ledger: Ledger): { lead: string; money: string }[] {
  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const otherName = other?.name ?? "them";
  return openBalances(ledger).map((row) => {
    const money = `${formatMoney(Math.abs(row.mine), row.currency)} ${row.currency}`;
    if (row.mine < 0) return { lead: `You owe ${otherName}`, money };
    return { lead: `${otherName} owes you`, money };
  });
}

export function HouseholdApp() {
  const [session, setSession] = useState<Session>({ status: "loading" });
  const dark = useSyncExternalStore(subscribeTheme, readDark, () => false);

  const loadSession = useCallback(async () => {
    try {
      const data = await api<{ setup: boolean; people?: Person[]; me?: Person | null }>("/api/session");
      if (!data.setup) {
        setSession({ status: "setup" });
        return;
      }
      if (!data.me) {
        setSession({ status: "login", people: data.people ?? [] });
        return;
      }
      const ledger = await api<Ledger>("/api/ledger");
      setSession({ status: "ready", ledger });
    } catch {
      setSession({ status: "error" });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<{ setup: boolean; people?: Person[]; me?: Person | null }>("/api/session")
      .then(async (data) => {
        if (cancelled) return;
        if (!data.setup) {
          setSession({ status: "setup" });
          return;
        }
        if (!data.me) {
          setSession({ status: "login", people: data.people ?? [] });
          return;
        }
        const ledger = await api<Ledger>("/api/ledger");
        if (!cancelled) setSession({ status: "ready", ledger });
      })
      .catch(() => {
        if (!cancelled) setSession({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {session.status === "loading" ? <LoadingState /> : null}
      {session.status === "error" ? <ErrorState onRetry={() => void loadSession()} /> : null}
      {session.status === "setup" ? (
        <SetupScreen dark={dark} onToggleTheme={toggleThemeStore} onReady={() => void loadSession()} />
      ) : null}
      {session.status === "login" ? (
        <LoginScreen people={session.people} dark={dark} onToggleTheme={toggleThemeStore} onReady={() => void loadSession()} />
      ) : null}
      {session.status === "ready" ? (
        <LedgerScreen
          ledger={session.ledger}
          dark={dark}
          onToggleTheme={toggleThemeStore}
          onChange={() => void loadSession()}
          onSignedOut={() => setSession({ status: "login", people: session.ledger.people })}
        />
      ) : null}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto pb-8" aria-live="polite">
      <p className="font-heading text-[28px] leading-[34px] font-bold">Opening the tab…</p>
    </div>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 overflow-y-auto pb-8">
      <h1 className="font-heading text-[28px] leading-[34px] font-bold">The tab didn’t load</h1>
      <p className="text-base leading-[22px] font-normal text-muted-foreground">
        Check the connection and try again. Your expenses are still saved.
      </p>
      <Button className={buttonClass} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function Wordmark({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: () => void }) {
  return (
    <div className="mb-8 flex items-center justify-between">
      <p className="font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
      <Button
        variant="outline"
        size="icon"
        className={iconButtonClass}
        onClick={onToggleTheme}
        aria-label={dark ? "Switch to light" : "Switch to dark"}
      >
        {dark ? <Sun /> : <Moon />}
      </Button>
    </div>
  );
}

function SetupScreen({
  dark,
  onToggleTheme,
  onReady,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onReady: () => void;
}) {
  const [yourName, setYourName] = useState("");
  const [theirName, setTheirName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/setup", {
        method: "POST",
        body: JSON.stringify({ yourName, theirName, password }),
      });
      onReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the household.");
      setBusy(false);
    }
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="font-heading text-[28px] leading-[34px] font-bold">Start the household</h1>
      <p className="mt-2 text-base leading-[22px] font-normal text-muted-foreground">
        Two names and one shared password. Each expense can be in its own currency.
      </p>
      <div className="mt-8 flex flex-col gap-4">
        <Field label="Your name" value={yourName} onChange={setYourName} autoComplete="nickname" />
        <Field label="Their name" value={theirName} onChange={setTheirName} autoComplete="off" />
        <Field
          label="Shared password"
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters. You'll both use it."
        />
      </div>
      {error ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button className={`${buttonClass} mt-8`} type="submit" disabled={busy}>
        {busy ? "Creating…" : "Create the tab"}
      </Button>
    </form>
  );
}

function LoginScreen({
  people,
  dark,
  onToggleTheme,
  onReady,
}: {
  people: Person[];
  dark: boolean;
  onToggleTheme: () => void;
  onReady: () => void;
}) {
  const [personId, setPersonId] = useState(people[0]?.id ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/session", {
        method: "POST",
        body: JSON.stringify({ personId, password }),
      });
      onReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't sign you in.");
      setBusy(false);
    }
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="font-heading text-[28px] leading-[34px] font-bold">Who’s adding?</h1>
      <p className="mt-2 text-base leading-[22px] font-normal text-muted-foreground">Pick your name, then the password you share.</p>
      <div className="mt-8 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Who you are">
        {people.map((person) => {
          const selected = person.id === personId;
          return (
            <button
              key={person.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setPersonId(person.id)}
              className={`welm-rim h-16 rounded-[16px] border px-3 text-base font-medium shadow-[var(--shadow-button)] dark:shadow-none ${
                selected
                  ? "welm-selected border-[var(--border-strong)] bg-[var(--button-fill)] text-foreground"
                  : "border-[var(--button-border)] bg-[var(--button-fill)] text-muted-foreground"
              }`}
            >
              {person.name}
            </button>
          );
        })}
      </div>
      <div className="mt-4">
        <Field label="Password" value={password} onChange={setPassword} type="password" autoComplete="current-password" />
      </div>
      {error ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button className={`${buttonClass} mt-8`} type="submit" disabled={busy || !personId}>
        {busy ? "Opening…" : "Open the tab"}
      </Button>
    </form>
  );
}

function LedgerScreen({
  ledger,
  dark,
  onToggleTheme,
  onChange,
  onSignedOut,
}: {
  ledger: Ledger;
  dark: boolean;
  onToggleTheme: () => void;
  onChange: () => void;
  onSignedOut: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [payment, setPayment] = useState<Settlement | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const lines = balanceParts(ledger);
  const activity = useMemo(() => filterActivity(buildActivity(ledger), query, ledger), [ledger, query]);

  async function signOut() {
    await api("/api/session", { method: "DELETE" });
    onSignedOut();
  }

  return (
    <div className="flex h-0 min-h-0 flex-1 flex-col overflow-hidden">
      <div className="h-0 min-h-0 flex-1 overflow-y-auto pb-4">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
          <p className="text-sm text-muted-foreground">Signed in as {ledger.me.name}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className={iconButtonClass}
            onClick={onToggleTheme}
            aria-label={dark ? "Switch to light" : "Switch to dark"}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
          <Button variant="ghost" className="h-10 rounded-full px-3 text-sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </header>

      <section className={`${cardClass} p-5`}>
        {lines.length === 0 ? (
          <>
            <p className="text-sm font-medium text-muted-foreground">Between you</p>
            <p className="font-heading mt-1 text-[38px] leading-[46px] font-semibold tracking-[-0.76px]">You’re even.</p>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            {lines.map((line) => (
              <p key={`${line.lead}-${line.money}`} className="font-heading text-[21px] leading-[26px] font-bold">
                {line.lead} <span className="whitespace-nowrap">{line.money}.</span>
              </p>
            ))}
          </div>
        )}
        <Button
          variant="outline"
          className={`${buttonClass} mt-4`}
          onClick={() => setSettleOpen(true)}
        >
          Settle up
        </Button>
      </section>

      <div className="mt-8 mb-3 flex items-center justify-between gap-3">
        <h2 className="font-heading text-[21px] leading-[26px] font-bold">Transactions</h2>
        <Button
          variant="outline"
          size="icon"
          className={iconButtonClass}
          aria-expanded={searching}
          aria-label={searching ? "Hide search" : "Search transactions"}
          onClick={() => {
            setSearching((open) => !open);
            if (searching) setQuery("");
          }}
        >
          <Search />
        </Button>
      </div>
      {searching ? (
        <Input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, person, or currency"
          aria-label="Search transactions"
          className={`${fieldClass} mb-3`}
        />
      ) : null}

      <section className="flex flex-col pb-2">
        {ledger.expenses.length === 0 && ledger.settlements.length === 0 ? (
          <div className="flex flex-col items-start gap-3 py-6">
            <span className="flex size-12 items-center justify-center rounded-[16px] bg-muted text-foreground">
              <Receipt />
            </span>
            <h2 className="font-heading text-[21px] leading-[26px] font-bold">Nothing shared yet</h2>
            <p className="text-base leading-[22px] font-normal text-muted-foreground">
              Add the groceries, the dinner, the train. The balance updates in whatever currency you paid.
            </p>
          </div>
        ) : activity.length === 0 ? (
          <p className="py-6 text-base text-muted-foreground">Nothing matches “{query.trim()}”.</p>
        ) : (
          <div className={`${cardClass} overflow-hidden`}>
            {activity.map((item, index) => (
              <TransactionRow
                key={item.key}
                item={item}
                ledger={ledger}
                divided={index < activity.length - 1}
                onOpen={() => {
                  if (item.kind === "expense") setDraft(draftFrom(item.expense, ledger.people));
                  else setPayment(item.settlement);
                }}
              />
            ))}
          </div>
        )}
      </section>

      </div>
      <div className="relative z-10 flex shrink-0 items-center justify-between bg-background pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button
          variant="outline"
          size="icon"
          disabled
          className={iconButtonClass}
          aria-label="More controls"
        >
          <Menu />
        </Button>
        <Button
          size="icon"
          className={fabClass}
          aria-label="Add expense"
          onClick={() => setDraft(blankDraft(ledger.me.id))}
        >
          <Plus />
        </Button>
      </div>

      {draft ? (
        <ExpenseSheet
          key={draft.id ?? "new"}
          draft={draft}
          ledger={ledger}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            onChange();
          }}
        />
      ) : null}
      {settleOpen ? (
        <SettleSheet
          key={lines.map((line) => line.money).join("|") || "even"}
          ledger={ledger}
          onClose={() => setSettleOpen(false)}
          onSaved={() => {
            setSettleOpen(false);
            onChange();
          }}
        />
      ) : null}
      {payment ? (
        <PaymentSheet
          key={payment.id}
          settlement={payment}
          ledger={ledger}
          onClose={() => setPayment(null)}
          onRemoved={() => {
            setPayment(null);
            onChange();
          }}
        />
      ) : null}
    </div>
  );
}

type ActivityItem =
  | { key: string; kind: "expense"; date: string; sort: string; expense: Expense }
  | { key: string; kind: "settlement"; date: string; sort: string; settlement: Settlement };

function buildActivity(ledger: Ledger): ActivityItem[] {
  const items: ActivityItem[] = [
    ...ledger.expenses.map((expense) => ({
      key: `e-${expense.id}`,
      kind: "expense" as const,
      date: expense.spentOn,
      sort: `${expense.spentOn}T${expense.createdAt}`,
      expense,
    })),
    ...ledger.settlements.map((settlement) => ({
      key: `s-${settlement.id}`,
      kind: "settlement" as const,
      date: settlement.settledOn,
      sort: `${settlement.settledOn}T${settlement.createdAt}`,
      settlement,
    })),
  ];
  return items.sort((a, b) => (a.sort < b.sort ? 1 : -1));
}

function filterActivity(items: ActivityItem[], query: string, ledger: Ledger): ActivityItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => rowText(item, ledger).toLowerCase().includes(needle));
}

function personName(people: Person[], id: string): string {
  return people.find((person) => person.id === id)?.name ?? "Someone";
}

function rowText(item: ActivityItem, ledger: Ledger): string {
  if (item.kind === "expense") {
    const payer = personName(ledger.people, item.expense.paidBy);
    return `${item.expense.description} ${payer} ${item.expense.currency} ${dayLabel(item.date)}`;
  }
  const from = personName(ledger.people, item.settlement.fromPerson);
  const to = personName(ledger.people, item.settlement.toPerson);
  return `${from} ${to} ${item.settlement.currency} ${dayLabel(item.date)} payment`;
}

function TransactionRow({
  item,
  ledger,
  divided,
  onOpen,
}: {
  item: ActivityItem;
  ledger: Ledger;
  divided: boolean;
  onOpen: () => void;
}) {
  const currency = item.kind === "expense" ? item.expense.currency : item.settlement.currency;
  const effect =
    item.kind === "expense"
      ? expenseEffect(item.expense.paidBy, item.expense.amountCents, item.expense.shares, ledger.me.id)
      : settlementEffect(
          item.settlement.fromPerson,
          item.settlement.toPerson,
          item.settlement.amountCents,
          ledger.me.id,
        );
  const title =
    item.kind === "expense"
      ? item.expense.description
      : `${personName(ledger.people, item.settlement.fromPerson)} paid ${personName(ledger.people, item.settlement.toPerson)}`;
  const detail =
    item.kind === "expense"
      ? `${personName(ledger.people, item.expense.paidBy)} paid: ${item.expense.currency} ${formatMoney(item.expense.amountCents, item.expense.currency)}`
      : `${item.settlement.currency} ${formatMoney(item.settlement.amountCents, item.settlement.currency)}`;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left active:opacity-70 dark:active:opacity-65 ${divided ? "border-b border-[var(--divider)]" : ""}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-[18px] font-medium text-muted-foreground">{dayLabel(item.date)}</span>
        <span className="block truncate text-[18px] leading-6 font-medium">{title}</span>
        <span className="block truncate text-sm leading-[18px] font-medium text-muted-foreground">{detail}</span>
      </span>
      <span className="shrink-0 text-base font-medium tabular-nums">{formatSigned(effect, currency)}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  hint,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  hint?: string;
  inputMode?: "text" | "decimal" | "numeric";
}) {
  const id = label.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className={fieldClass}
        value={value}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ExpenseSheet({
  draft,
  ledger,
  onClose,
  onSaved,
}: {
  draft: Draft;
  ledger: Ledger;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const people = orderedPeople(ledger.people);
  const first = people[0];
  const second = people[1];
  const amountMinor = parseMinor(form.amount, form.currency);
  const split =
    first && second && amountMinor != null
      ? sharesFromPercent(amountMinor, first.id, second.id, form.percent)
      : null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!first || !second) return;
    const minor = parseMinor(form.amount, form.currency);
    if (minor == null) {
      setError(
        minorExponent(form.currency) === 0
          ? `Enter a whole number of ${form.currency}.`
          : `Enter an amount in ${form.currency}.`,
      );
      return;
    }
    const shares = sharesFromPercent(minor, first.id, second.id, form.percent);
    const other = form.paidBy === first.id ? second : first;
    const otherShareMinor = shares.find((share) => share.personId === other.id)?.shareCents ?? 0;
    setBusy(true);
    setError("");
    const payload = {
      description: form.description,
      amountMinor: minor,
      currency: form.currency,
      paidBy: form.paidBy,
      otherShareMinor,
      spentOn: form.spentOn,
    };
    try {
      if (form.id) {
        await api(`/api/expenses/${form.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else {
        await api("/api/expenses", { method: "POST", body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save that expense.");
      setBusy(false);
    }
  }

  async function remove() {
    if (!form.id) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/expenses/${form.id}`, { method: "DELETE" });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that expense.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={sheetClass} showCloseButton>
        <DialogHeader>
          <DialogTitle className="font-heading text-[21px] font-bold">
            {form.id ? "Edit expense" : "Add expense"}
          </DialogTitle>
          <DialogDescription>Who paid, and how the two of you split it.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Paid by</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Paid by">
              {people.map((person) => {
                const selected = person.id === form.paidBy;
                return (
                  <button
                    key={person.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setForm({ ...form, paidBy: person.id })}
                    className={`welm-rim h-11 rounded-full border px-2 text-sm font-medium shadow-[var(--shadow-button)] dark:shadow-none ${
                      selected
                        ? "welm-selected border-[var(--border-strong)] bg-[var(--button-fill)] text-foreground"
                        : "border-[var(--button-border)] bg-[var(--button-fill)] text-muted-foreground"
                    }`}
                  >
                    {person.name}
                  </button>
                );
              })}
            </div>
          </div>
          <Field label="Name" value={form.description} onChange={(description) => setForm({ ...form, description })} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="spent-on">Date</Label>
            <Input
              id="spent-on"
              type="date"
              className={fieldClass}
              value={form.spentOn}
              onChange={(event) => setForm({ ...form, spentOn: event.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="amount">Amount</Label>
            <div className="flex gap-2">
              <Input
                id="amount"
                inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                autoComplete="off"
                placeholder={minorExponent(form.currency) === 0 ? "0" : minorExponent(form.currency) === 3 ? "0.000" : "0.00"}
                value={form.amount}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
                className={`${fieldClass} min-w-0 flex-1`}
              />
              <select
                aria-label="Currency"
                value={form.currency}
                onChange={(event) => setForm({ ...form, currency: event.target.value as Currency })}
                className={`${fieldClass} w-[7.5rem] shrink-0`}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-sm text-muted-foreground">{currencyName(form.currency)}</p>
          </div>
          {first && second ? (
            <div className={`${cardClass} p-3`}>
              <p className="text-sm font-medium">Split</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {[first, second].map((person, index) => {
                  const percent = index === 0 ? form.percent : 100 - form.percent;
                  const share = split?.[index]?.shareCents;
                  return (
                    <div key={person.id} className="rounded-[8px] bg-[var(--field)] px-3 py-2">
                      <p className="truncate text-sm text-muted-foreground">{person.name}</p>
                      <p className="mt-1 text-base font-medium">{percent}%</p>
                      <p className="text-sm tabular-nums">
                        {share == null ? "—" : formatMoney(share, form.currency)}
                      </p>
                    </div>
                  );
                })}
              </div>
              <input
                className="mt-2 h-8 w-full cursor-pointer appearance-auto"
                style={{ accentColor: "var(--foreground)" }}
                type="range"
                min={0}
                max={100}
                step={1}
                value={form.percent}
                aria-label={`${first.name}'s share of the expense`}
                aria-valuetext={`${form.percent}% ${first.name}, ${100 - form.percent}% ${second.name}`}
                onChange={(event) =>
                  setForm({ ...form, percent: Math.max(0, Math.min(100, Number(event.target.value))) })
                }
              />
            </div>
          ) : null}
          </div>
          <div className="flex shrink-0 flex-col gap-2 pt-3">
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              {form.id ? (
                <Button
                  type="button"
                  variant={confirming ? "outline" : "ghost"}
                  className={`h-12 rounded-full px-4 ${confirming ? "border-destructive text-destructive" : ""}`}
                  onClick={() => {
                    if (confirming) void remove();
                    else setConfirming(true);
                  }}
                  disabled={busy}
                >
                  {confirming ? <Trash2 /> : null}
                  {confirming ? (busy ? "Removing…" : "Delete") : "Delete"}
                </Button>
              ) : null}
              <Button className={`${buttonClass} flex-1`} type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SettleSheet({
  ledger,
  onClose,
  onSaved,
}: {
  ledger: Ledger;
  onClose: () => void;
  onSaved: () => void;
}) {
  const open = openBalances(ledger);
  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const [currency, setCurrency] = useState(open[0]?.currency ?? "USD");
  const current = open.find((row) => row.currency === currency) ?? open[0];
  const [amount, setAmount] = useState(current ? minorToInput(Math.abs(current.mine), current.currency) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function chooseCurrency(next: string) {
    setCurrency(next);
    const row = open.find((item) => item.currency === next);
    if (row) setAmount(minorToInput(Math.abs(row.mine), next));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!current) return;
    const amountMinor = parseMinor(amount, current.currency);
    if (amountMinor == null) {
      setError("Enter how much was paid.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/settlements", {
        method: "POST",
        body: JSON.stringify({ amountMinor, currency: current.currency, settledOn: todayIso() }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't record that payment.");
      setBusy(false);
    }
  }

  const headline = !current
    ? "You’re even."
    : current.mine < 0
      ? `You pay ${other?.name ?? "them"}`
      : `${other?.name ?? "They"} pays you`;

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className={sheetClass}>
        <DialogHeader>
          <DialogTitle className="font-heading text-[21px] font-bold">Settle up</DialogTitle>
          <DialogDescription>
            {current ? `${headline}. A partial payment is fine.` : "Nothing is outstanding in any currency."}
          </DialogDescription>
        </DialogHeader>
        {current ? (
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            {open.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="settle-currency">Currency</Label>
                <select
                  id="settle-currency"
                  value={current.currency}
                  onChange={(event) => chooseCurrency(event.target.value)}
                  className={fieldClass}
                >
                  {open.map((row) => (
                    <option key={row.currency} value={row.currency}>
                      {row.currency} · {formatMoney(Math.abs(row.mine), row.currency)}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-base">
                {formatMoney(Math.abs(current.mine), current.currency)} {current.currency} outstanding.
              </p>
            )}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="settle-amount">Amount</Label>
              <Input
                id="settle-amount"
                inputMode={minorExponent(current.currency) === 0 ? "numeric" : "decimal"}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={`${fieldClass} h-16 text-center font-heading text-[38px] leading-[46px] font-semibold tracking-[-0.76px]`}
              />
            </div>
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
            <Button className={buttonClass} type="submit" disabled={busy}>
              {busy ? "Saving…" : "Record payment"}
            </Button>
          </form>
        ) : (
          <Button className={buttonClass} type="button" onClick={onClose}>
            Close
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PaymentSheet({
  settlement,
  ledger,
  onClose,
  onRemoved,
}: {
  settlement: Settlement;
  ledger: Ledger;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const from = personName(ledger.people, settlement.fromPerson);
  const to = personName(ledger.people, settlement.toPerson);

  async function remove() {
    setBusy(true);
    try {
      await api(`/api/settlements/${settlement.id}`, { method: "DELETE" });
      onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that payment.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={sheetClass}>
        <DialogHeader>
          <DialogTitle className="font-heading text-[21px] font-bold">Payment</DialogTitle>
          <DialogDescription>
            {dayLabel(settlement.settledOn)}. {from} paid {to}.
          </DialogDescription>
        </DialogHeader>
        <p className="font-heading text-[38px] leading-[46px] font-semibold tracking-[-0.76px]">
          {formatMoney(settlement.amountCents, settlement.currency)} {settlement.currency}
        </p>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {confirming ? (
          <Button
            variant="outline"
            className="h-12 rounded-full border-destructive text-destructive"
            onClick={() => void remove()}
            disabled={busy}
          >
            <Trash2 />
            {busy ? "Removing…" : "Delete this payment"}
          </Button>
        ) : (
          <Button variant="ghost" className="h-12 rounded-full" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

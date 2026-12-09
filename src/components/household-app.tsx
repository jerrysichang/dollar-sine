"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, History, LogOut, Menu, Moon, Plus, Receipt, Search, Sun, Trash2 } from "lucide-react";
import { latestPhoneCopy, readPhoneCopies, rememberPhoneCopy, type PhoneCopy } from "@/lib/phone-copy";
import { buttonClass, cardClass, fabClass, fieldClass, iconButtonClass, sheetClass } from "@/components/welm";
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
  formatMoney,
  formatSigned,
  minorExponent,
  minorToInput,
  parseMinor,
  todayIso,
} from "@/lib/money";
import { expenseEffect, settlementEffect } from "@/lib/split";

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
  savedAs?: { summary: string; createdAt: string } | null;
};
type Session =
  | { status: "loading" }
  | { status: "error"; phoneCopy: PhoneCopy | null }
  | { status: "setup" }
  | { status: "login"; people: Person[] }
  | { status: "ready"; ledger: Ledger; phoneCopyAt?: string };

type OpenBalance = { currency: string; mine: number };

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

function savedWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function readyFromLive(ledger: Ledger): Session {
  rememberPhoneCopy(ledger);
  return { status: "ready", ledger };
}

function dayLabel(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  const month = date.toLocaleDateString("en-GB", { month: "short" });
  return `${date.getDate()} ${month} ${date.getFullYear()}`;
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
      setSession(readyFromLive(ledger));
    } catch {
      setSession({ status: "error", phoneCopy: latestPhoneCopy() });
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
        if (!cancelled) setSession(readyFromLive(ledger));
      })
      .catch(() => {
        if (!cancelled) setSession({ status: "error", phoneCopy: latestPhoneCopy() });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {session.status === "loading" ? <LoadingState /> : null}
      {session.status === "error" ? (
        <ErrorState
          phoneCopy={session.phoneCopy}
          onRetry={() => void loadSession()}
          onOpenCopy={() => {
            if (!session.phoneCopy) return;
            setSession({
              status: "ready",
              ledger: session.phoneCopy.ledger as Ledger,
              phoneCopyAt: session.phoneCopy.createdAt,
            });
          }}
        />
      ) : null}
      {session.status === "setup" ? (
        <SetupScreen dark={dark} onToggleTheme={toggleThemeStore} onReady={() => void loadSession()} />
      ) : null}
      {session.status === "login" ? (
        <LoginScreen people={session.people} dark={dark} onToggleTheme={toggleThemeStore} onReady={() => void loadSession()} />
      ) : null}
      {session.status === "ready" ? (
        <LedgerScreen
          ledger={session.ledger}
          phoneCopyAt={session.phoneCopyAt}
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

function ErrorState({
  phoneCopy,
  onRetry,
  onOpenCopy,
}: {
  phoneCopy: PhoneCopy | null;
  onRetry: () => void;
  onOpenCopy: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 overflow-y-auto pb-8">
      <h1 className="font-heading text-[28px] leading-[34px] font-bold">The tab didn’t load</h1>
      {phoneCopy ? (
        <p className="text-base leading-[22px] font-normal text-muted-foreground">
          The live tab didn’t answer. This phone still has a copy from {savedWhen(phoneCopy.createdAt)}. Opening it
          doesn’t change anything.
        </p>
      ) : (
        <p className="text-base leading-[22px] font-normal text-muted-foreground">
          Check the connection and try again. Saved copies stay on the shared tab and on this phone.
        </p>
      )}
      {phoneCopy ? (
        <Button className={buttonClass} onClick={onOpenCopy}>
          Open the copy on this phone
        </Button>
      ) : null}
      <Button variant="outline" className={buttonClass} onClick={onRetry}>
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
              className={`welm-rim h-16 rounded-[16px] border-0 bg-[var(--button-fill)] px-3 text-base font-medium shadow-none ${
                selected ? "text-foreground" : "text-muted-foreground"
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

function AccountMenu({
  name,
  dark,
  onToggleTheme,
  onHistory,
  onSignOut,
}: {
  name: string;
  dark: boolean;
  onToggleTheme: () => void;
  onHistory: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-[var(--overlay)]"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      ) : null}
      <div
        style={{ position: "absolute" }}
        className={`welm-rim welm-floating bottom-0 left-0 z-50 border-0 bg-[var(--button-fill)] text-foreground transition-[width,height,border-radius] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? "h-64 w-[calc(100%-5.5rem)] rounded-[16px]" : "size-16 rounded-full"
        }`}
      >
        <div className="h-full w-full overflow-hidden rounded-[inherit]">
          {open ? (
            <div className="flex h-full flex-col">
              <p className="flex h-16 items-center px-4 text-base font-medium">Signed in as {name}</p>
              <button
                type="button"
                className="welm-rule flex h-16 w-full items-center gap-3 px-4 text-left text-base font-medium active:bg-[var(--button-press)]"
                onClick={() => {
                  setOpen(false);
                  onHistory();
                }}
              >
                <History className="size-5" />
                History
              </button>
              <button
                type="button"
                className="welm-rule flex h-16 w-full items-center gap-3 px-4 text-left text-base font-medium active:bg-[var(--button-press)]"
                onClick={onToggleTheme}
              >
                {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
                {dark ? "Light mode" : "Dark mode"}
              </button>
              <button
                type="button"
                className="welm-rule flex h-16 w-full items-center gap-3 px-4 text-left text-base font-medium active:bg-[var(--button-press)]"
                onClick={onSignOut}
              >
                <LogOut className="size-5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="flex size-16 items-center justify-center"
              aria-label="Open menu"
              aria-expanded={false}
              onClick={() => setOpen(true)}
            >
              <Menu className="size-6" />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function LedgerScreen({
  ledger,
  phoneCopyAt,
  dark,
  onToggleTheme,
  onChange,
  onSignedOut,
}: {
  ledger: Ledger;
  phoneCopyAt?: string;
  dark: boolean;
  onToggleTheme: () => void;
  onChange: () => void;
  onSignedOut: () => void;
}) {
  const router = useRouter();
  const [settleOpen, setSettleOpen] = useState(false);
  const [payment, setPayment] = useState<Settlement | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const lines = balanceParts(ledger);
  const activity = useMemo(() => filterActivity(buildActivity(ledger), query, ledger), [ledger, query]);

  async function signOut() {
    await api("/api/session", { method: "DELETE" });
    onSignedOut();
  }

  return (
    <div className="flex h-0 min-h-0 flex-1 flex-col overflow-hidden">
      <div className="h-0 min-h-0 flex-1 overflow-y-auto pb-6">
      {historyOpen ? (
        <HistoryPanel onClose={() => setHistoryOpen(false)} />
      ) : (
      <>
      {phoneCopyAt ? (
        <p className="mb-4 text-sm leading-[18px] font-medium text-muted-foreground">
          This is the copy saved on this phone at {savedWhen(phoneCopyAt)}. The live tab didn’t load, so nothing here
          has been changed.
        </p>
      ) : null}
      <header className="mb-6">
        <p className="font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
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
                  if (item.kind === "expense") router.push(`/expense/${item.expense.id}`);
                  else setPayment(item.settlement);
                }}
              />
            ))}
          </div>
        )}
      </section>
      </>
      )}

      </div>
      <div className="relative z-10 shrink-0 bg-background pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="relative flex items-end justify-end">
          <AccountMenu
            name={ledger.me.name}
            dark={dark}
            onToggleTheme={onToggleTheme}
            onHistory={() => setHistoryOpen(true)}
            onSignOut={() => void signOut()}
          />
          <Button
            size="icon"
            className={fabClass}
            aria-label="Add expense"
            onClick={() => router.push("/expense/new")}
          >
            <Plus className="size-6" />
          </Button>
        </div>
      </div>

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
  onOpen?: () => void;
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

  const className = `flex w-full items-center gap-3 px-4 py-3 text-left ${divided ? "welm-rule-b" : ""}`;
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-[18px] font-medium text-muted-foreground">{dayLabel(item.date)}</span>
        <span className="block truncate text-[18px] leading-6 font-medium">{title}</span>
        <span className="block truncate text-sm leading-[18px] font-medium text-muted-foreground">{detail}</span>
      </span>
      <span className="shrink-0 text-base font-medium tabular-nums">{formatSigned(effect, currency)}</span>
      {onOpen ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" /> : null}
    </>
  );
  if (!onOpen) return <div className={className}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${className} active:opacity-70 dark:active:opacity-65`}
    >
      {body}
    </button>
  );
}

type HistoryEntry = {
  id: string;
  summary: string;
  createdAt: string;
  personName: string;
  source: "shared" | "phone";
  ledger?: Ledger;
};

function HistoryPanel({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [notice, setNotice] = useState("");
  const [opened, setOpened] = useState<HistoryEntry | null>(null);
  const [openedLedger, setOpenedLedger] = useState<Ledger | null>(null);
  const [busyId, setBusyId] = useState("");
  const [openError, setOpenError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api<{ snapshots: { id: string; summary: string; createdAt: string; personName: string }[] }>("/api/snapshots")
      .then((data) => {
        if (cancelled) return;
        setEntries(data.snapshots.map((row) => ({ ...row, source: "shared" as const })));
      })
      .catch(() => {
        if (cancelled) return;
        setNotice("The shared history didn’t load. These copies are on this phone.");
        setEntries(
          readPhoneCopies().map((copy) => ({
            id: copy.id,
            summary: copy.summary,
            createdAt: copy.createdAt,
            personName: copy.ledger.me.name,
            source: "phone" as const,
            ledger: copy.ledger as Ledger,
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function openEntry(entry: HistoryEntry) {
    setOpenError("");
    if (entry.ledger) {
      setOpened(entry);
      setOpenedLedger(entry.ledger);
      return;
    }
    setBusyId(entry.id);
    try {
      const data = await api<{ snapshot: { ledger: Ledger } }>(`/api/snapshots/${entry.id}`);
      setOpened(entry);
      setOpenedLedger(data.snapshot.ledger);
    } catch (error) {
      setOpenError(error instanceof Error ? error.message : "Couldn't open that saved state.");
    } finally {
      setBusyId("");
    }
  }

  function download(entry: HistoryEntry, body: Ledger) {
    const blob = new Blob(
      [JSON.stringify({ summary: entry.summary, savedAt: entry.createdAt, by: entry.personName, ledger: body }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `expenses-${entry.createdAt.slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (opened && openedLedger) {
    const lines = balanceParts(openedLedger);
    const activity = buildActivity(openedLedger);
    return (
      <div>
        <h1 className="font-heading text-[28px] leading-[34px] font-bold">{opened.summary}</h1>
        <p className="mt-2 text-base leading-[22px] font-normal text-muted-foreground">
          Saved {savedWhen(opened.createdAt)} by {opened.personName}. This is a past copy. The live tab is unchanged.
        </p>
        <section className={`${cardClass} mt-6 p-5`}>
          {lines.length === 0 ? (
            <p className="font-heading text-[21px] leading-[26px] font-bold">You were even.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {lines.map((line) => (
                <p key={`${line.lead}-${line.money}`} className="font-heading text-[21px] leading-[26px] font-bold">
                  {line.lead} <span className="whitespace-nowrap">{line.money}.</span>
                </p>
              ))}
            </div>
          )}
        </section>
        <h2 className="font-heading mt-8 mb-3 text-[21px] leading-[26px] font-bold">Transactions then</h2>
        {activity.length === 0 ? (
          <p className="text-base text-muted-foreground">Nothing had been shared yet.</p>
        ) : (
          <div className={`${cardClass} overflow-hidden`}>
            {activity.map((item, index) => (
              <TransactionRow
                key={item.key}
                item={item}
                ledger={openedLedger}
                divided={index < activity.length - 1}
              />
            ))}
          </div>
        )}
        <div className="mt-6 flex flex-col gap-3 pb-2">
          <Button variant="outline" className={`${buttonClass} w-full`} onClick={() => download(opened, openedLedger)}>
            Save a file copy
          </Button>
          <Button
            variant="outline"
            className={`${buttonClass} w-full`}
            onClick={() => {
              setOpened(null);
              setOpenedLedger(null);
            }}
          >
            Back to history
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="font-heading text-[28px] leading-[34px] font-bold">History</h1>
      <p className="mt-2 text-base leading-[22px] font-normal text-muted-foreground">
        Newest first. Open a row to see the tab as it was then. The live expenses stay as they are.
      </p>
      {notice ? <p className="mt-4 text-sm font-medium text-muted-foreground">{notice}</p> : null}
      {entries === null ? (
        <p className="mt-6 text-base text-muted-foreground">Opening saved states…</p>
      ) : entries.length === 0 ? (
        <p className="mt-6 text-base text-muted-foreground">Nothing has been saved on this phone yet.</p>
      ) : (
        <div className={`${cardClass} mt-6 overflow-hidden`}>
          {entries.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              disabled={busyId === entry.id}
              onClick={() => void openEntry(entry)}
              className={`flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left active:opacity-70 disabled:opacity-60 dark:active:opacity-65 ${
                index < entries.length - 1 ? "welm-rule-b" : ""
              }`}
            >
              <span className="text-[18px] leading-6 font-medium">{entry.summary}</span>
              <span className="text-sm leading-[18px] font-medium text-muted-foreground">
                {entry.personName} · {savedWhen(entry.createdAt)}
                {entry.source === "phone" ? " · On this phone" : ""}
              </span>
            </button>
          ))}
        </div>
      )}
      {openError ? (
        <p className="mt-4 text-sm text-destructive" role="alert">
          {openError}
        </p>
      ) : null}
      <Button variant="outline" className={`${buttonClass} mt-6 w-full`} onClick={onClose}>
        Back to the live tab
      </Button>
    </div>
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
            className={`${buttonClass} text-destructive!`}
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

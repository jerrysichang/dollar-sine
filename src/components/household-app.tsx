"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  Car,
  Heart,
  Home,
  Moon,
  Plane,
  Plus,
  Receipt,
  ShoppingBasket,
  Sofa,
  Sun,
  Ticket,
  Trash2,
  Utensils,
  Zap,
  Circle,
} from "lucide-react";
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
  CATEGORIES,
  CURRENCIES,
  formatMoney,
  parseCents,
  todayIso,
  type Category,
  type Currency,
} from "@/lib/money";
import { inferMode, type SplitMode } from "@/lib/split";

type Person = { id: string; name: string; sortOrder: number };
type Share = { personId: string; shareCents: number };
type Expense = {
  id: string;
  description: string;
  amountCents: number;
  paidBy: string;
  category: string;
  spentOn: string;
  note: string | null;
  createdAt: string;
  shares: Share[];
};
type Settlement = {
  id: string;
  fromPerson: string;
  toPerson: string;
  amountCents: number;
  settledOn: string;
  note: string | null;
  createdAt: string;
};
type Ledger = {
  me: Person;
  people: Person[];
  currency: string;
  expenses: Expense[];
  settlements: Settlement[];
  balances: Record<string, number>;
};
type Session =
  | { status: "loading" }
  | { status: "error" }
  | { status: "setup" }
  | { status: "login"; people: Person[]; currency: string }
  | { status: "ready"; ledger: Ledger };

type Draft = {
  id?: string;
  description: string;
  amount: string;
  paidBy: string;
  mode: SplitMode;
  otherShare: string;
  category: Category;
  spentOn: string;
  note: string;
};

const fieldClass =
  "h-12 rounded-lg border-border bg-[var(--field)] px-3 text-base shadow-[inset_0_2px_3px_rgba(0,0,0,0.22)] md:text-base";
const inkClass =
  "h-12 rounded-full bg-primary px-6 text-base text-primary-foreground shadow-[0_2px_2px_rgba(0,0,0,0.13)] hover:bg-primary/90";
const paperClass =
  "h-12 rounded-full border-border bg-card px-5 text-base text-foreground shadow-[0_2px_2px_rgba(0,0,0,0.13)] hover:bg-card";
const sheetClass =
  "top-auto bottom-0 left-0 max-h-[min(92dvh,760px)] w-full max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-[32px] rounded-b-none p-5 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[32px]";

const categoryIcon: Record<string, typeof Receipt> = {
  Groceries: ShoppingBasket,
  Dining: Utensils,
  Rent: Home,
  Utilities: Zap,
  Transport: Car,
  Travel: Plane,
  Household: Sofa,
  Health: Heart,
  Fun: Ticket,
  Other: Circle,
};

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

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

function shortDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function monthLabel(iso: string): string {
  return new Date(`${iso.slice(0, 7)}-02T12:00:00`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

function blankDraft(paidBy: string): Draft {
  return {
    description: "",
    amount: "",
    paidBy,
    mode: "even",
    otherShare: "",
    category: "Groceries",
    spentOn: todayIso(),
    note: "",
  };
}

export function HouseholdApp() {
  const [session, setSession] = useState<Session>({ status: "loading" });
  const dark = useSyncExternalStore(subscribeTheme, readDark, () => false);

  const loadSession = useCallback(async () => {
    try {
      const data = await api<{
        setup: boolean;
        people?: Person[];
        currency?: string;
        me?: Person | null;
      }>("/api/session");
      if (!data.setup) {
        setSession({ status: "setup" });
        return;
      }
      if (!data.me) {
        setSession({
          status: "login",
          people: data.people ?? [],
          currency: data.currency ?? "USD",
        });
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
    api<{
      setup: boolean;
      people?: Person[];
      currency?: string;
      me?: Person | null;
    }>("/api/session")
      .then(async (data) => {
        if (cancelled) return;
        if (!data.setup) {
          setSession({ status: "setup" });
          return;
        }
        if (!data.me) {
          setSession({
            status: "login",
            people: data.people ?? [],
            currency: data.currency ?? "USD",
          });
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
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      {session.status === "loading" ? <LoadingState /> : null}
      {session.status === "error" ? <ErrorState onRetry={() => void loadSession()} /> : null}
      {session.status === "setup" ? (
        <SetupScreen dark={dark} onToggleTheme={toggleThemeStore} onReady={() => void loadSession()} />
      ) : null}
      {session.status === "login" ? (
        <LoginScreen
          people={session.people}
          dark={dark}
          onToggleTheme={toggleThemeStore}
          onReady={() => void loadSession()}
        />
      ) : null}
      {session.status === "ready" ? (
        <LedgerScreen
          ledger={session.ledger}
          dark={dark}
          onToggleTheme={toggleThemeStore}
          onChange={() => void loadSession()}
          onSignedOut={() =>
            setSession({
              status: "login",
              people: session.ledger.people,
              currency: session.ledger.currency,
            })
          }
        />
      ) : null}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex flex-1 flex-col justify-end pb-8" aria-live="polite">
      <p className="font-heading text-[28px] leading-9 font-bold">Opening the tab…</p>
    </div>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-1 flex-col justify-center gap-4">
      <h1 className="font-heading text-[28px] leading-9 font-bold">The tab didn’t load</h1>
      <p className="text-base leading-6 text-muted-foreground">
        Check the connection and try again. Your expenses are still saved.
      </p>
      <Button className={inkClass} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

function Wordmark({
  dark,
  onToggleTheme,
}: {
  dark: boolean;
  onToggleTheme: () => void;
}) {
  return (
    <div className="mb-8 flex items-center justify-between">
      <p className="font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
      <Button
        variant="outline"
        size="icon"
        className="size-10 rounded-full border-border bg-card shadow-[0_2px_2px_rgba(0,0,0,0.13)]"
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
  const [currency, setCurrency] = useState<Currency>("USD");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/setup", {
        method: "POST",
        body: JSON.stringify({ yourName, theirName, password, currency }),
      });
      onReady();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the household.");
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-1 flex-col" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="font-heading text-[28px] leading-9 font-bold">Start the household</h1>
      <p className="mt-2 text-base leading-6 text-muted-foreground">
        Two names, one shared password. Either of you can add an expense from your phone.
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
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="currency">Currency</Label>
          <select
            id="currency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value as Currency)}
            className={fieldClass}
          >
            {CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error ? <p className="mt-4 text-sm text-destructive" role="alert">{error}</p> : null}
      <Button className={`${inkClass} mt-8`} type="submit" disabled={busy}>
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
    <form className="flex flex-1 flex-col" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="font-heading text-[28px] leading-9 font-bold">Who’s adding?</h1>
      <p className="mt-2 text-base leading-6 text-muted-foreground">
        Pick your name, then the password you share.
      </p>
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
              className={`h-16 rounded-2xl border px-3 text-base font-medium shadow-[0_2px_2px_rgba(0,0,0,0.13)] ${
                selected
                  ? "border-foreground bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground"
              }`}
            >
              {person.name}
            </button>
          );
        })}
      </div>
      <div className="mt-4">
        <Field
          label="Password"
          value={password}
          onChange={setPassword}
          type="password"
          autoComplete="current-password"
        />
      </div>
      {error ? <p className="mt-4 text-sm text-destructive" role="alert">{error}</p> : null}
      <Button className={`${inkClass} mt-8`} type="submit" disabled={busy || !personId}>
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
  const [selected, setSelected] = useState<Expense | null>(null);
  const [error, setError] = useState("");

  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const mine = ledger.balances[ledger.me.id] ?? 0;
  const activity = useMemo(() => buildActivity(ledger), [ledger]);

  async function signOut() {
    await api("/api/session", { method: "DELETE" });
    onSignedOut();
  }

  async function undoSettlement(id: string) {
    setError("");
    try {
      await api(`/api/settlements/${id}`, { method: "DELETE" });
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't undo that payment.");
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <p className="font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
          <p className="text-sm text-muted-foreground">Signed in as {ledger.me.name}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-10 rounded-full border-border bg-card shadow-[0_2px_2px_rgba(0,0,0,0.13)]"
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

      <section className="rounded-2xl border border-border bg-card p-5 shadow-[0_2px_2px_rgba(0,0,0,0.13)]">
        <p className="text-sm font-medium text-muted-foreground">
          {mine === 0
            ? "Between you"
            : mine > 0
              ? `${other?.name ?? "They"} ${other ? "owes" : "owe"} you`
              : `You owe ${other?.name ?? "them"}`}
        </p>
        <p className="font-heading mt-1 text-[38px] leading-[46px] font-semibold">
          {formatMoney(Math.abs(mine), ledger.currency)}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {mine === 0 ? "Nothing outstanding." : "Every split and payment is included."}
        </p>
        <div className="mt-5 flex gap-2">
          <Button
            className={`${inkClass} flex-1`}
            onClick={() => {
              setError("");
              setDraft(blankDraft(ledger.me.id));
            }}
          >
            <Plus />
            Add expense
          </Button>
          {mine !== 0 ? (
            <Button
              variant="outline"
              className={paperClass}
              onClick={() => {
                setError("");
                setSettleOpen(true);
              }}
            >
              Settle
            </Button>
          ) : null}
        </div>
      </section>

      {error ? <p className="mt-4 text-sm text-destructive" role="alert">{error}</p> : null}

      <section className="mt-8 flex flex-col gap-2 pb-6">
        {activity.length === 0 ? (
          <div className="flex flex-col items-start gap-3 py-6">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-foreground">
              <Receipt />
            </span>
            <h2 className="font-heading text-[21px] leading-[26px] font-bold">Nothing shared yet</h2>
            <p className="text-base leading-6 text-muted-foreground">
              Add the groceries, the dinner, the electric bill. {other?.name ?? "They"} will see it too.
            </p>
          </div>
        ) : (
          activity.map((item, index) => {
            const previous = activity[index - 1];
            const heading = !previous || monthLabel(previous.date) !== monthLabel(item.date);
            return (
              <div key={item.key}>
                {heading ? (
                  <h2 className="mt-4 mb-2 text-sm font-medium tracking-wide text-muted-foreground uppercase">
                    {monthLabel(item.date)}
                  </h2>
                ) : null}
                {item.kind === "expense" ? (
                  <button
                    type="button"
                    onClick={() => setSelected(item.expense)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-3 py-3 text-left shadow-[0_2px_2px_rgba(0,0,0,0.08)]"
                  >
                    <CategoryMark category={item.expense.category} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-medium">{item.expense.description}</span>
                      <span className="block text-sm leading-5 text-muted-foreground">
                        {shortDate(item.expense.spentOn)} · {splitCaption(item.expense, ledger)}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-base font-medium">
                        {formatMoney(item.expense.amountCents, ledger.currency)}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {effectCaption(item.expense, ledger)}
                      </span>
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-3 py-3 shadow-[0_2px_2px_rgba(0,0,0,0.08)]">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-card text-sm font-medium">
                      ✓
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-medium">{settlementTitle(item.settlement, ledger)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {shortDate(item.settlement.settledOn)}
                        {item.settlement.note ? ` · ${item.settlement.note}` : ""}
                      </span>
                    </span>
                    <span className="text-right">
                    <span className="block text-base font-medium">
                      {formatMoney(item.settlement.amountCents, ledger.currency)}
                    </span>
                    <button
                      type="button"
                      className="text-sm text-muted-foreground underline-offset-2 hover:underline"
                      onClick={() => void undoSettlement(item.settlement.id)}
                    >
                      Undo
                    </button>
                  </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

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
          onError={setError}
        />
      ) : null}
      {settleOpen ? (
        <SettleSheet
          key={mine}
          ledger={ledger}
          onClose={() => setSettleOpen(false)}
          onSaved={() => {
            setSettleOpen(false);
            onChange();
          }}
        />
      ) : null}
      {selected ? (
      <DetailSheet
        key={selected.id}
        expense={selected}
        ledger={ledger}
        onClose={() => setSelected(null)}
        onEdit={() => {
          if (!selected) return;
          const otherShare = selected.shares.find((share) => share.personId !== selected.paidBy)?.shareCents ?? 0;
          setDraft({
            id: selected.id,
            description: selected.description,
            amount: centsToInput(selected.amountCents),
            paidBy: selected.paidBy,
            mode: inferMode(selected.amountCents, otherShare),
            otherShare: centsToInput(otherShare),
            category: (CATEGORIES as readonly string[]).includes(selected.category)
              ? (selected.category as Category)
              : "Other",
            spentOn: selected.spentOn,
            note: selected.note ?? "",
          });
          setSelected(null);
        }}
        onRemoved={() => {
          setSelected(null);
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

function personName(ledger: Ledger, id: string): string {
  const person = ledger.people.find((item) => item.id === id);
  if (!person) return "Someone";
  return person.id === ledger.me.id ? "You" : person.name;
}

function splitCaption(expense: Expense, ledger: Ledger): string {
  const payer = personName(ledger, expense.paidBy);
  const otherShare = expense.shares.find((share) => share.personId !== expense.paidBy)?.shareCents ?? 0;
  if (otherShare === 0) {
    return payer === "You" ? "You · personal" : `${payer} · personal`;
  }
  const mode = inferMode(expense.amountCents, otherShare);
  if (mode === "even") return `${payer} · even`;
  return `${payer} · custom`;
}

function effectCaption(expense: Expense, ledger: Ledger): string {
  const myShare = expense.shares.find((share) => share.personId === ledger.me.id)?.shareCents ?? 0;
  if (expense.paidBy === ledger.me.id) {
    const owed = expense.amountCents - myShare;
    if (owed === 0) return "no split";
    return `owed ${formatMoney(owed, ledger.currency)}`;
  }
  if (myShare === 0) return "not your share";
  return `your share ${formatMoney(myShare, ledger.currency)}`;
}

function settlementTitle(settlement: Settlement, ledger: Ledger): string {
  const from = personName(ledger, settlement.fromPerson);
  const to = personName(ledger, settlement.toPerson);
  if (from === "You") return `You paid ${to}`;
  if (to === "You") return `${from} paid you`;
  return `${from} paid ${to}`;
}

function CategoryMark({ category }: { category: string }) {
  const Icon = categoryIcon[category] ?? Circle;
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
      <Icon className="size-5" />
    </span>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  autoComplete?: string;
  hint?: string;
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
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ChoiceRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={label}>
        {options.map((option) => {
          const selected = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(option.id)}
              className={`h-11 rounded-full border px-2 text-sm font-medium ${
                selected ? "border-foreground bg-primary text-primary-foreground" : "border-border bg-card text-foreground"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ExpenseSheet({
  draft,
  ledger,
  onClose,
  onSaved,
  onError,
}: {
  draft: Draft;
  ledger: Ledger;
  onClose: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const [form, setForm] = useState(draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const other = ledger.people.find((person) => person.id !== form.paidBy);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const amountCents = parseCents(form.amount);
    if (amountCents == null) {
      setError("Enter an amount, like 42.50.");
      return;
    }
    let otherShareCents: number | undefined;
    if (form.mode === "custom") {
      otherShareCents = parseCents(form.otherShare, true) ?? -1;
      if (otherShareCents < 0 || otherShareCents > amountCents) {
        setError(`${other?.name ?? "Their"} share has to fit inside the total.`);
        return;
      }
    }
    setBusy(true);
    setError("");
    const payload = {
      description: form.description,
      amountCents,
      paidBy: form.paidBy,
      mode: form.mode,
      otherShareCents,
      category: form.category,
      spentOn: form.spentOn,
      note: form.note,
    };
    try {
      if (form.id) {
        await api(`/api/expenses/${form.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      } else {
        await api("/api/expenses", { method: "POST", body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't save that expense.";
      setError(message);
      onError(message);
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
          <DialogDescription>Who paid, and how you want to split it.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="amount">Amount</Label>
              <Input
                id="amount"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={form.amount}
                onChange={(event) => setForm({ ...form, amount: event.target.value })}
                className={`${fieldClass} h-16 text-center font-heading text-[32px] font-semibold`}
              />
            </div>
            <Field
              label="What for"
              value={form.description}
              onChange={(description) => setForm({ ...form, description })}
            />
            <ChoiceRow
              label="Who paid"
              value={form.paidBy}
              onChange={(paidBy) => setForm({ ...form, paidBy })}
              options={[...ledger.people]
                .sort((a, b) => (a.id === ledger.me.id ? -1 : b.id === ledger.me.id ? 1 : 0))
                .map((person) => ({
                id: person.id,
                label: person.id === ledger.me.id ? "You" : person.name,
              }))}
            />
            <ChoiceRow
              label="Split"
              value={form.mode}
              onChange={(mode) => setForm({ ...form, mode: mode as SplitMode })}
              options={[
                { id: "even", label: "Even" },
                { id: "mine", label: "Just payer" },
                { id: "custom", label: "Custom" },
              ]}
            />
            {form.mode === "custom" ? (
              <Field
                label={`${other?.name ?? "Their"} share`}
                value={form.otherShare}
                onChange={(otherShare) => setForm({ ...form, otherShare })}
                hint="The rest stays with the person who paid."
              />
            ) : null}
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Category</span>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((category) => {
                  const selected = form.category === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setForm({ ...form, category })}
                      className={`h-8 rounded-full border px-3 text-sm ${
                        selected ? "border-foreground bg-primary text-primary-foreground" : "border-border bg-card"
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>
            </div>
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
            <Field
              label="Note"
              value={form.note}
              onChange={(note) => setForm({ ...form, note })}
              hint="Optional."
            />
            {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            <Button className={inkClass} type="submit" disabled={busy}>
              {busy ? "Saving…" : form.id ? "Save changes" : "Add to the tab"}
            </Button>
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
  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const mine = ledger.balances[ledger.me.id] ?? 0;
  const [amount, setAmount] = useState(centsToInput(Math.abs(mine)));
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const amountCents = parseCents(amount);
    if (amountCents == null) {
      setError("Enter how much was paid.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/settlements", {
        method: "POST",
        body: JSON.stringify({ amountCents, settledOn: todayIso(), note }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't record that payment.");
      setBusy(false);
    }
  }

  const headline = mine > 0 ? `${other?.name ?? "They"} pays you` : `You pay ${other?.name ?? "them"}`;

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className={sheetClass}>
        <DialogHeader>
          <DialogTitle className="font-heading text-[21px] font-bold">Settle up</DialogTitle>
          <DialogDescription>{headline}. A partial payment is fine.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={onSubmit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settle-amount">Amount</Label>
            <Input
              id="settle-amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={`${fieldClass} h-16 text-center font-heading text-[32px] font-semibold`}
            />
          </div>
          <Field label="Note" value={note} onChange={setNote} hint="Optional. Venmo, cash, whatever you used." />
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
          <Button className={inkClass} type="submit" disabled={busy}>
            {busy ? "Saving…" : "Record payment"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DetailSheet({
  expense,
  ledger,
  onClose,
  onEdit,
  onRemoved,
}: {
  expense: Expense;
  ledger: Ledger;
  onClose: () => void;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    try {
      await api(`/api/expenses/${expense.id}`, { method: "DELETE" });
      onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that expense.");
      setBusy(false);
    }
  }

  const otherShare = expense?.shares.find((share) => share.personId !== expense.paidBy);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className={sheetClass}>
          <>
            <DialogHeader>
              <DialogTitle className="font-heading text-[21px] font-bold">{expense.description}</DialogTitle>
              <DialogDescription>
                {expense.category} · {shortDate(expense.spentOn)}
              </DialogDescription>
            </DialogHeader>
            <p className="font-heading text-[38px] leading-[46px] font-semibold">
              {formatMoney(expense.amountCents, ledger.currency)}
            </p>
            <p className="text-base text-muted-foreground">
              {personName(ledger, expense.paidBy)} paid.{" "}
              {otherShare && otherShare.shareCents > 0
                ? `${personName(ledger, otherShare.personId)}’s share is ${formatMoney(otherShare.shareCents, ledger.currency)}.`
                : "Nothing was split."}
            </p>
            {expense.note ? <p className="text-base">{expense.note}</p> : null}
            {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            <div className="flex gap-2">
              <Button className={`${inkClass} flex-1`} onClick={onEdit}>
                Edit
              </Button>
              {confirming ? (
                <Button
                  variant="outline"
                  className="h-12 rounded-full border-destructive px-4 text-destructive"
                  onClick={() => void remove()}
                  disabled={busy}
                >
                  <Trash2 />
                  {busy ? "Removing…" : "Remove"}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className={paperClass}
                  onClick={() => setConfirming(true)}
                >
                  Delete
                </Button>
              )}
            </div>
          </>
      </DialogContent>
    </Dialog>
  );
}

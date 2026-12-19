"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, History, LogOut, Menu, Moon, Plus, Receipt, Search, Sun, Trash2, X } from "lucide-react";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { openExpense, primeAmountKeyboard } from "@/lib/nav";
import { useVault } from "@/components/vault-provider";
import { viewSnapshot, type Snapshot } from "@/lib/vault";
import type { PhoneCopy } from "@/lib/phone-copy";
import { Drawer, useDrawerClose } from "@/components/drawer";
import { buttonClass, cardClass, fabClass, fieldClass, iconButtonClass, largeButtonClass, largeIconButtonClass } from "@/components/welm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDollarEntry, formatMoney, formatSigned, minorExponent, minorToInput, parseMinor } from "@/lib/money";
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
  snapshots?: Snapshot[];
  savedAs?: { summary: string; createdAt: string } | null;
};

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

function savedWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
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

function balanceParts(ledger: Ledger): { lead: string; money: string; owed: boolean }[] {
  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const otherName = other?.name ?? "them";
  return openBalances(ledger).map((row) => {
    const money = `${formatMoney(Math.abs(row.mine), row.currency)} ${row.currency}`;
    if (row.mine < 0) return { lead: `You owe ${otherName}`, money, owed: true };
    return { lead: `${otherName} owes you`, money, owed: false };
  });
}

export function HouseholdApp() {
  const vault = useVault();
  const dark = useSyncExternalStore(subscribeTheme, readDark, () => false);

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {vault.status === "loading" ? <LoadingState /> : null}
      {vault.status === "error" ? (
        <ErrorState phoneCopy={vault.phoneCopy} onRetry={vault.retry} onOpenCopy={vault.viewSavedCopy} />
      ) : null}
      {vault.status === "setup" ? (
        <SetupScreen
          dark={dark}
          onToggleTheme={toggleThemeStore}
          onCreate={vault.create}
          onCancel={vault.showGate}
        />
      ) : null}
      {vault.status === "gate" ? (
        <GateScreen
          dark={dark}
          onToggleTheme={toggleThemeStore}
          initialError={vault.error}
          onOpen={vault.open}
          onCreate={vault.showSetup}
        />
      ) : null}
      {vault.status === "pick" ? (
        <PickScreen people={vault.people} dark={dark} onToggleTheme={toggleThemeStore} onChoose={vault.choose} />
      ) : null}
      {vault.status === "ready" ? (
        <LedgerScreen
          ledger={vault.ledger}
          phoneCopyAt={vault.phoneCopyAt}
          dark={dark}
          onToggleTheme={toggleThemeStore}
          onSignedOut={vault.signOut}
        />
      ) : null}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto pb-8" aria-live="polite">
      <p className="welm-copy font-heading text-[28px] leading-[34px] font-bold">Opening the tab…</p>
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
      <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">The tab didn’t load</h1>
      {phoneCopy ? (
        <p className="welm-copy text-base leading-[22px] font-normal text-muted-foreground">
          The live tab didn’t answer. This phone still has a copy from {savedWhen(phoneCopy.createdAt)}. Opening it
          doesn’t change anything.
        </p>
      ) : (
        <p className="welm-copy text-base leading-[22px] font-normal text-muted-foreground">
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
      <p className="welm-copy font-heading text-[21px] leading-[26px] font-bold">Expenses</p>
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
  onCreate,
  onCancel,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onCreate: (yourName: string, theirName: string, password: string) => Promise<void>;
  onCancel: () => void;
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
      await onCreate(yourName, theirName, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the household.");
      setBusy(false);
    }
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">Start the household</h1>
      <p className="welm-copy mt-2 text-base leading-[22px] font-normal text-muted-foreground">
        Two names and one shared password. This tab is separate from 103e9, so use a different password than that sync phrase.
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
        <p className="welm-copy mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button className={`${buttonClass} mt-8`} type="submit" disabled={busy}>
        {busy ? "Creating…" : "Create the tab"}
      </Button>
      <Button variant="ghost" className="mt-3 h-12 rounded-full" type="button" onClick={onCancel}>
        Open an existing tab
      </Button>
    </form>
  );
}

function GateScreen({
  dark,
  onToggleTheme,
  initialError,
  onOpen,
  onCreate,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  initialError?: string;
  onOpen: (password: string) => Promise<void>;
  onCreate: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError ?? "");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onOpen(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open the tab.");
      setBusy(false);
    }
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]" onSubmit={onSubmit}>
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">Open the tab</h1>
      <p className="welm-copy mt-2 text-base leading-[22px] font-normal text-muted-foreground">
        The password you both share for expenses. It is separate from the 103e9 sync phrase.
      </p>
      <div className="mt-8">
        <Field label="Password" value={password} onChange={setPassword} type="password" autoComplete="current-password" />
      </div>
      {error ? (
        <p className="welm-copy mt-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button className={`${buttonClass} mt-8`} type="submit" disabled={busy || password.length === 0}>
        {busy ? "Opening…" : "Open the tab"}
      </Button>
      <Button variant="ghost" className="mt-3 h-12 rounded-full" type="button" onClick={onCreate}>
        Start a new tab
      </Button>
    </form>
  );
}

function PickScreen({
  people,
  dark,
  onToggleTheme,
  onChoose,
}: {
  people: Person[];
  dark: boolean;
  onToggleTheme: () => void;
  onChoose: (personId: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <Wordmark dark={dark} onToggleTheme={onToggleTheme} />
      <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">Who’s adding?</h1>
      <p className="welm-copy mt-2 text-base leading-[22px] font-normal text-muted-foreground">This phone will remember the choice.</p>
      <div className="mt-8 grid grid-cols-2 gap-3">
        {people.map((person) => (
          <button
            key={person.id}
            type="button"
            onClick={() => onChoose(person.id)}
            className="welm-rim h-16 rounded-[16px] border-0 bg-[var(--button-fill)] px-3 text-base font-medium shadow-none"
          >
            {person.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function AccountMenu({
  dark,
  onToggleTheme,
  onHistory,
  onSignOut,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onHistory: () => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const scrim = (
    <button
      type="button"
      className={`fab-scrim fixed inset-0 z-40 bg-[var(--overlay)] ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      aria-label="Close menu"
      aria-hidden={!open}
      tabIndex={open ? 0 : -1}
      onClick={() => setOpen(false)}
    />
  );

  return (
    <>
      {mounted ? createPortal(scrim, document.body) : null}
      <div data-open={open} className="fab-menu pointer-events-auto welm-rim welm-floating border-0 bg-[var(--button-fill)] text-foreground">
        <div className="absolute inset-0 overflow-hidden rounded-[inherit]">
          <div className="fab-menu-panel flex flex-col" aria-hidden={!open}>
            <p className="flex h-16 items-center px-4 text-base font-medium">Signed in as you</p>
            <button
              type="button"
              className="welm-rule flex h-16 w-full items-center gap-3 px-4 text-left text-base font-medium active:bg-[var(--button-press)]"
              tabIndex={open ? 0 : -1}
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
              tabIndex={open ? 0 : -1}
              onClick={onToggleTheme}
            >
              {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
              {dark ? "Light mode" : "Dark mode"}
            </button>
            <button
              type="button"
              className="welm-rule flex h-16 w-full items-center gap-3 px-4 text-left text-base font-medium active:bg-[var(--button-press)]"
              tabIndex={open ? 0 : -1}
              onClick={onSignOut}
            >
              <LogOut className="size-5" />
              Sign out
            </button>
          </div>
          <button
            type="button"
            className="fab-menu-icon absolute bottom-0 left-0 flex size-16 items-center justify-center"
            aria-label="Open menu"
            aria-expanded={open}
            tabIndex={open ? -1 : 0}
            onClick={() => setOpen(true)}
          >
            <Menu className="size-6" />
          </button>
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
  onSignedOut,
}: {
  ledger: Ledger;
  phoneCopyAt?: string;
  dark: boolean;
  onToggleTheme: () => void;
  onSignedOut: () => void;
}) {
  const [settleOpen, setSettleOpen] = useState(false);
  const [payment, setPayment] = useState<Settlement | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const vault = useVault();
  const lines = balanceParts(ledger);
  const activity = useMemo(() => filterActivity(buildActivity(ledger), query, ledger), [ledger, query]);

  function signOut() {
    onSignedOut();
  }

  return (
    <div className="relative flex h-0 min-h-0 flex-1 flex-col overflow-hidden">
      {historyOpen ? null : (
        <h1 className="relative z-10 shrink-0 bg-background welm-copy pb-6 font-heading text-[28px] leading-[34px] font-bold">
          Expenses
        </h1>
      )}
      <div className="relative h-0 min-h-0 flex-1">
      <PullToRefresh onRefresh={vault.refresh} className="h-full overflow-y-auto pb-[calc(7rem+env(safe-area-inset-bottom))]">
      {historyOpen ? (
        <HistoryPanel ledger={ledger} onClose={() => setHistoryOpen(false)} />
      ) : (
      <>
      {phoneCopyAt ? (
        <p className="welm-copy mb-4 text-sm leading-[18px] font-medium text-muted-foreground">
          This is the copy saved on this phone at {savedWhen(phoneCopyAt)}. The live tab didn’t load, so nothing here
          has been changed.
        </p>
      ) : null}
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
                {line.lead}{" "}
                <span className={`whitespace-nowrap ${line.owed ? "text-owe" : "text-gain"}`}>{line.money}.</span>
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
        <h2 className="welm-copy font-heading text-[21px] leading-[26px] font-bold">Transactions</h2>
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
        <div className="relative mb-3">
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name, person, or currency"
            aria-label="Search transactions"
            className={`${fieldClass} ${query ? "pr-12" : ""}`}
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-foreground"
              onClick={() => setQuery("")}
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
      ) : null}

      <section className="flex flex-col pb-2">
        {ledger.expenses.length === 0 && ledger.settlements.length === 0 ? (
          <div className="welm-copy flex flex-col items-start gap-3 py-6">
            <span className="flex size-12 items-center justify-center rounded-[16px] bg-muted text-foreground">
              <Receipt />
            </span>
            <h2 className="font-heading text-[21px] leading-[26px] font-bold">Nothing shared yet</h2>
            <p className="text-base leading-[22px] font-normal text-muted-foreground">
              Add the groceries, the dinner, the train. The balance updates in whatever currency you paid.
            </p>
          </div>
        ) : activity.length === 0 ? (
          <p className="welm-copy py-6 text-base text-muted-foreground">Nothing matches “{query.trim()}”.</p>
        ) : (
          <div className={`${cardClass} overflow-hidden`}>
            {activity.map((item, index) => (
              <TransactionRow
                key={item.key}
                item={item}
                ledger={ledger}
                divided={index < activity.length - 1}
                onOpen={() => {
                  if (item.kind === "expense") openExpense(item.expense.id);
                  else setPayment(item.settlement);
                }}
              />
            ))}
          </div>
        )}
      </section>
      </>
      )}

      </PullToRefresh>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2 pt-2 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div className="pointer-events-none relative flex items-end justify-end">
          <div className="@container pointer-events-none absolute inset-x-0 bottom-0 z-50">
            <AccountMenu
              dark={dark}
              onToggleTheme={onToggleTheme}
              onHistory={() => setHistoryOpen(true)}
              onSignOut={() => void signOut()}
            />
          </div>
          <Button
            size="icon"
            className={`${fabClass} pointer-events-auto relative z-10`}
            aria-label="Add expense"
            onClick={() => {
              primeAmountKeyboard();
              openExpense("new");
            }}
          >
            <Plus className="size-6" />
          </Button>
        </div>
      </div>

      {settleOpen ? (
        <SettleSheet
          ledger={ledger}
          onClose={() => setSettleOpen(false)}
          onSaved={() => setSettleOpen(false)}
        />
      ) : null}
      {payment ? (
        <PaymentSheet
          key={payment.id}
          settlement={payment}
          ledger={ledger}
          onClose={() => setPayment(null)}
          onRemoved={() => setPayment(null)}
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
    return `${item.expense.description} ${payer} you ${item.expense.currency} ${dayLabel(item.date)}`;
  }
  const from = personName(ledger.people, item.settlement.fromPerson);
  const to = personName(ledger.people, item.settlement.toPerson);
  return `${from} ${to} you ${item.settlement.currency} ${dayLabel(item.date)} payment`;
}

function named(people: Person[], id: string, meId: string, atStart = false): string {
  if (id === meId) return atStart ? "You" : "you";
  return personName(people, id);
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
      : `${named(ledger.people, item.settlement.fromPerson, ledger.me.id, true)} paid ${named(ledger.people, item.settlement.toPerson, ledger.me.id)}`;
  const detail =
    item.kind === "expense"
      ? `${named(ledger.people, item.expense.paidBy, ledger.me.id, true)} paid: ${item.expense.currency} ${formatMoney(item.expense.amountCents, item.expense.currency)}`
      : `${item.settlement.currency} ${formatMoney(item.settlement.amountCents, item.settlement.currency)}`;

  const className = `flex w-full items-center gap-3 px-4 py-3 text-left ${divided ? "welm-rule-b" : ""}`;
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-[18px] font-medium text-muted-foreground">{dayLabel(item.date)}</span>
        <span className="block truncate text-[18px] leading-6 font-medium">{title}</span>
        <span className="block truncate text-sm leading-[18px] font-medium text-muted-foreground">{detail}</span>
      </span>
      <span
        className={`shrink-0 text-base font-medium tabular-nums ${
          effect < 0 ? "text-owe" : effect > 0 ? "text-gain" : ""
        }`}
      >
        {formatSigned(effect, currency)}
      </span>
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
  snapshot?: Snapshot;
};

function HistoryPanel({ ledger, onClose }: { ledger: Ledger; onClose: () => void }) {
  const entries: HistoryEntry[] = (ledger.snapshots ?? []).map((snapshot) => ({
    id: snapshot.id,
    summary: snapshot.summary,
    createdAt: snapshot.createdAt,
    personName: snapshot.personName,
    source: "shared" as const,
    snapshot,
  }));
  const [opened, setOpened] = useState<HistoryEntry | null>(null);
  const [openedLedger, setOpenedLedger] = useState<Ledger | null>(null);

  function openEntry(entry: HistoryEntry) {
    if (!entry.snapshot) return;
    setOpened(entry);
    setOpenedLedger(viewSnapshot(entry.snapshot, ledger.me));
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
        <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">{opened.summary}</h1>
        <p className="welm-copy mt-2 text-base leading-[22px] font-normal text-muted-foreground">
          Saved {savedWhen(opened.createdAt)} by {opened.personName === ledger.me.name ? "you" : opened.personName}. This is a past copy. The live tab is unchanged.
        </p>
        <section className={`${cardClass} mt-6 p-5`}>
          {lines.length === 0 ? (
            <p className="font-heading text-[21px] leading-[26px] font-bold">You were even.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {lines.map((line) => (
                <p key={`${line.lead}-${line.money}`} className="font-heading text-[21px] leading-[26px] font-bold">
                  {line.lead}{" "}
                <span className={`whitespace-nowrap ${line.owed ? "text-owe" : "text-gain"}`}>{line.money}.</span>
                </p>
              ))}
            </div>
          )}
        </section>
        <h2 className="welm-copy font-heading mt-8 mb-3 text-[21px] leading-[26px] font-bold">Transactions then</h2>
        {activity.length === 0 ? (
          <p className="welm-copy text-base text-muted-foreground">Nothing had been shared yet.</p>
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
      <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">History</h1>
      <p className="welm-copy mt-2 text-base leading-[22px] font-normal text-muted-foreground">
        Newest first. Open a row to see the tab as it was then. The live expenses stay as they are.
      </p>
      {entries.length === 0 ? (
        <p className="welm-copy mt-6 text-base text-muted-foreground">Nothing has been saved yet.</p>
      ) : (
        <div className={`${cardClass} mt-6 overflow-hidden`}>
          {entries.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => openEntry(entry)}
              className={`flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left active:opacity-70 dark:active:opacity-65 ${
                index < entries.length - 1 ? "welm-rule-b" : ""
              }`}
            >
              <span className="text-[18px] leading-6 font-medium">{entry.summary}</span>
              <span className="text-sm leading-[18px] font-medium text-muted-foreground">
                {entry.personName === ledger.me.name ? "You" : entry.personName} · {savedWhen(entry.createdAt)}
              </span>
            </button>
          ))}
        </div>
      )}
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
      <Label className="welm-copy" htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className={fieldClass}
        value={value}
        type={type}
        inputMode={inputMode}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <p className="welm-copy text-sm text-muted-foreground">{hint}</p> : null}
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
  const vault = useVault();
  const open = openBalances(ledger);
  const other = ledger.people.find((person) => person.id !== ledger.me.id);
  const [currency, setCurrency] = useState(open[0]?.currency ?? "USD");
  const current = open.find((row) => row.currency === currency) ?? open[0];
  const [amount, setAmount] = useState(current ? minorToInput(Math.abs(current.mine), current.currency) : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dismiss = useRef<(() => void) | null>(null);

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
      await vault.recordPayment(amountMinor, current.currency);
      if (dismiss.current) dismiss.current();
      else onSaved();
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
    <Drawer label="Settle up" onClose={onClose} dismissRef={dismiss}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="font-heading text-[21px] font-bold">Settle up</h2>
          <p className="text-base leading-[22px] font-normal">
            {current ? `${headline}. A partial payment is fine.` : "Nothing is outstanding in any currency."}
          </p>
        </div>
        {current ? (
          <form id="settle-payment" className="flex flex-col gap-4" onSubmit={onSubmit}>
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
                onChange={(event) => setAmount(formatDollarEntry(event.target.value, current.currency))}
                className={`${fieldClass} h-16 py-0 text-center font-heading text-[28px] leading-8 font-semibold`}
              />
            </div>
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </form>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        <SettleClose />
        <Button className={largeButtonClass} type="submit" form="settle-payment" disabled={busy || !current}>
          {busy ? "Saving…" : "Record payment"}
        </Button>
      </div>
    </Drawer>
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
  const vault = useVault();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dismiss = useRef<(() => void) | null>(null);
  const from = named(ledger.people, settlement.fromPerson, ledger.me.id, true);
  const to = named(ledger.people, settlement.toPerson, ledger.me.id);

  async function remove() {
    setBusy(true);
    try {
      await vault.removePayment(settlement.id);
      if (dismiss.current) dismiss.current();
      else onRemoved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that payment.");
      setBusy(false);
    }
  }

  return (
    <Drawer label="Payment" onClose={onClose} dismissRef={dismiss}>
        <div className="flex flex-col gap-2">
          <h2 className="font-heading text-[21px] font-bold">Payment</h2>
          <p className="text-base leading-[22px] font-normal">
            {dayLabel(settlement.settledOn)}. {from} paid {to}.
          </p>
        </div>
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
            className={`${largeButtonClass} text-destructive!`}
            onClick={() => void remove()}
            disabled={busy}
          >
            <Trash2 />
            {busy ? "Removing…" : "Delete this payment"}
          </Button>
        ) : (
          <Button variant="ghost" className="h-16 rounded-full text-base" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
    </Drawer>
  );
}

function SettleClose() {
  const close = useDrawerClose();
  return (
    <Button type="button" className={largeIconButtonClass} aria-label="Close" onClick={close}>
      <X className="size-6" />
    </Button>
  );
}

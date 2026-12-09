"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Selector } from "@/components/selector";
import { buttonClass, cardClass, fieldClass, iconButtonClass } from "@/components/welm";
import {
  CURRENCIES,
  currencyName,
  formatMoney,
  isCurrency,
  minorExponent,
  minorToInput,
  parseMinor,
  todayIso,
  type Currency,
} from "@/lib/money";
import { sharesFromPercent } from "@/lib/split";

type Person = { id: string; name: string; sortOrder: number };
type Share = { personId: string; shareCents: number };
type Expense = {
  id: string;
  description: string;
  amountCents: number;
  currency: string;
  paidBy: string;
  spentOn: string;
  shares: Share[];
};
type Ledger = {
  me: Person;
  people: Person[];
  expenses: Expense[];
};

type Draft = {
  id?: string;
  description: string;
  amount: string;
  currency: Currency;
  paidBy: string;
  percent: number;
  spentOn: string;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { "content-type": "application/json", ...init.headers } : init?.headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const error = new Error(data.error || "Something went wrong.") as Error & { status?: number };
    error.status = res.status;
    throw error;
  }
  return data;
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

function draftFor(ledger: Ledger, expenseId?: string): Draft {
  const expense = expenseId ? ledger.expenses.find((item) => item.id === expenseId) : undefined;
  return expense ? draftFrom(expense, ledger.people) : blankDraft(ledger.me.id);
}

function leave(router: ReturnType<typeof useRouter>) {
  if (window.history.length > 1) router.back();
  else router.push("/");
}

export function ExpenseScreen({ expenseId }: { expenseId?: string }) {
  const router = useRouter();
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<Ledger>("/api/ledger")
      .then((data) => {
        if (cancelled) return;
        if (expenseId && !data.expenses.some((expense) => expense.id === expenseId)) {
          setMissing(true);
        }
        setLedger(data);
      })
      .catch((error: Error & { status?: number }) => {
        if (cancelled) return;
        if (error.status === 401) router.replace("/");
        else setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [expenseId, router]);

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {failed ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 pb-8">
          <h1 className="font-heading text-[28px] leading-[34px] font-bold">The expense didn’t load</h1>
          <Button className={buttonClass} onClick={() => router.push("/")}>
            Back to the tab
          </Button>
        </div>
      ) : missing ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 pb-8">
          <h1 className="font-heading text-[28px] leading-[34px] font-bold">That expense is gone</h1>
          <p className="text-base leading-[22px] font-normal text-muted-foreground">
            It was deleted, or it never belonged to this household.
          </p>
          <Button className={buttonClass} onClick={() => router.push("/")}>
            Back to the tab
          </Button>
        </div>
      ) : !ledger ? (
        <div className="flex min-h-0 flex-1 flex-col justify-end pb-8" aria-live="polite">
          <p className="font-heading text-[28px] leading-[34px] font-bold">Opening the expense…</p>
        </div>
      ) : (
        <ExpenseForm
          key={expenseId ?? "new"}
          ledger={ledger}
          draft={draftFor(ledger, expenseId)}
          onClose={() => leave(router)}
          onDone={() => router.replace("/")}
        />
      )}
    </div>
  );
}

function ExpenseForm({
  ledger,
  draft,
  onClose,
  onDone,
}: {
  ledger: Ledger;
  draft: Draft;
  onClose: () => void;
  onDone: () => void;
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
      onDone();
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
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove that expense.");
      setBusy(false);
    }
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={iconButtonClass}
          aria-label="Back"
          onClick={onClose}
        >
          <ChevronLeft />
        </Button>
        <h1 className="font-heading mt-4 text-[28px] leading-[34px] font-bold">
          {form.id ? "Edit expense" : "Add expense"}
        </h1>
        <p className="mt-2 text-base leading-[22px] font-normal text-muted-foreground">
          Who paid, and how the two of you split it.
        </p>

        <div className="mt-8 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm leading-[18px] font-medium">Paid by</span>
            <Selector
              label="Paid by"
              value={form.paidBy}
              onChange={(paidBy) => setForm({ ...form, paidBy })}
              options={people.map((person) => ({ label: person.name, value: person.id }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="expense-name">Name</Label>
            <Input
              id="expense-name"
              className={fieldClass}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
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
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="amount">Amount</Label>
            <div className="flex gap-2">
              <Input
                id="amount"
                inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                autoComplete="off"
                placeholder={
                  minorExponent(form.currency) === 0 ? "0" : minorExponent(form.currency) === 3 ? "0.000" : "0.00"
                }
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
                {[first, second].map((person, personIndex) => {
                  const percent = personIndex === 0 ? form.percent : 100 - form.percent;
                  const share = split?.[personIndex]?.shareCents;
                  return (
                    <div key={person.id} className="rounded-[8px] bg-[var(--field)] px-3 py-2">
                      <p className="truncate text-sm text-muted-foreground">{person.name}</p>
                      <p className="mt-1 text-base font-medium">{percent}%</p>
                      <p className="text-sm tabular-nums">{share == null ? "—" : formatMoney(share, form.currency)}</p>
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
      </div>
      <div className="flex shrink-0 flex-col gap-2 bg-background pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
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
  );
}

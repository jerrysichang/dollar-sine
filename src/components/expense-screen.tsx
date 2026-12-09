"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Selector } from "@/components/selector";
import { SplitSlider } from "@/components/slider";
import { buttonClass, cardClass, fieldClass, iconButtonClass, sheetClass } from "@/components/welm";
import {
  CURRENCIES,
  currencyName,
  isCurrency,
  minorExponent,
  minorToInput,
  parseMinor,
  todayIso,
  type Currency,
} from "@/lib/money";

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
  /** First person's exact share. Null until an amount or the slider sets it. */
  firstShareMinor: number | null;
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
    firstShareMinor: null,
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
    firstShareMinor: share,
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


const ctaButtonClass =
  "welm-rim welm-cta h-16 flex-1 rounded-full border-0! bg-[var(--button-fill)]! px-6 text-base! font-medium text-foreground! shadow-none hover:bg-[var(--button-fill)]! active:bg-[var(--button-press)]! focus-visible:ring-0 disabled:shadow-none";
const ctaIconClass =
  "welm-rim welm-cta size-16 rounded-full border-0! bg-[var(--button-fill)]! text-foreground! shadow-none hover:bg-[var(--button-fill)]! active:bg-[var(--button-press)]! focus-visible:ring-0";

function dateLabel(iso: string): string {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  const month = date.toLocaleDateString("en-GB", { month: "short" });
  return `${date.getDate()} ${month} ${date.getFullYear()}`;
}

function percentFromShare(share: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((share * 100) / total)));
}

function shareFromPercent(total: number, percent: number): number {
  return Math.round((total * percent) / 100);
}

function sharesFor(
  total: number | null,
  percent: number,
  exact: number | null,
  firstId?: string,
  secondId?: string,
): Share[] | null {
  if (total == null || !firstId || !secondId) return null;
  const firstShare = exact == null ? shareFromPercent(total, percent) : Math.max(0, Math.min(total, exact));
  return [
    { personId: firstId, shareCents: firstShare },
    { personId: secondId, shareCents: total - firstShare },
  ];
}

function currencySymbol(code: string): string {
  try {
    const part = new Intl.NumberFormat("en-US", { style: "currency", currency: code })
      .formatToParts(0)
      .find((item) => item.type === "currency");
    return part?.value ?? code;
  } catch {
    return code;
  }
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
  const [drawer, setDrawer] = useState<"date" | "currency" | null>(null);
  const [currencyQuery, setCurrencyQuery] = useState("");
  const [shareDraft, setShareDraft] = useState<{ id: string; text: string } | null>(null);
  const people = orderedPeople(ledger.people);
  const first = people[0];
  const second = people[1];
  const amountMinor = parseMinor(form.amount, form.currency);
  const split = sharesFor(amountMinor, form.percent, form.firstShareMinor, first?.id, second?.id);
  const currencies = CURRENCIES.filter((currency) => {
    const needle = currencyQuery.trim().toLowerCase();
    if (!needle) return true;
    return currency.code.toLowerCase().includes(needle) || currency.name.toLowerCase().includes(needle);
  });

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
    const shares = sharesFor(minor, form.percent, form.firstShareMinor, first.id, second.id) ?? [];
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

  function chooseCurrency(next: Currency) {
    let amount = form.amount;
    if (minorExponent(next) === 0) amount = amount.split(".")[0] ?? "";
    const nextMinor = parseMinor(amount, next);
    const firstShareMinor = nextMinor == null ? null : shareFromPercent(nextMinor, form.percent);
    setShareDraft(null);
    setForm({ ...form, currency: next, amount, firstShareMinor });
    setDrawer(null);
    setCurrencyQuery("");
  }

  function onTotalChange(text: string) {
    const next = parseMinor(text, form.currency);
    let firstShareMinor = form.firstShareMinor;
    let percent = form.percent;
    if (next != null && amountMinor != null && amountMinor > 0 && firstShareMinor != null) {
      firstShareMinor = Math.max(0, Math.min(next, Math.round((firstShareMinor * next) / amountMinor)));
      percent = percentFromShare(firstShareMinor, next);
    } else if (next != null) {
      firstShareMinor = shareFromPercent(next, form.percent);
    }
    setShareDraft(null);
    setForm({ ...form, amount: text, percent, firstShareMinor });
  }

  function onShareChange(personId: string, text: string) {
    setShareDraft({ id: personId, text });
    if (!first || !second || amountMinor == null) return;
    const parsed = parseMinor(text, form.currency, true);
    if (parsed == null) return;
    const clamped = Math.min(parsed, amountMinor);
    const firstShareMinor = personId === first.id ? clamped : amountMinor - clamped;
    setForm({
      ...form,
      percent: percentFromShare(firstShareMinor, amountMinor),
      firstShareMinor,
    });
  }

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
      <h1 className="font-heading shrink-0 pt-2 pb-6 text-[28px] leading-[34px] font-bold">
        {form.id ? "Edit expense" : "Add expense"}
      </h1>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
            <span className="shrink-0 text-base font-medium">Paid by</span>
            <div className="w-[min(100%,13.5rem)]">
              <Selector
                size="medium"
                onCard
                label="Paid by"
                value={form.paidBy}
                onChange={(paidBy) => setForm({ ...form, paidBy })}
                options={people.map((person) => ({ label: person.name, value: person.id }))}
              />
            </div>
          </div>
          <div className="welm-rule flex min-h-14 items-center gap-4 px-4">
            <label htmlFor="expense-name" className="shrink-0 text-base font-medium">
              Name
            </label>
            <input
              id="expense-name"
              value={form.description}
              placeholder="Name"
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              className="min-w-0 flex-1 bg-transparent text-right text-base font-normal text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="welm-rule flex min-h-14 items-center justify-between gap-4 px-4">
            <span className="shrink-0 text-base font-medium">Date</span>
            <button
              type="button"
              className="text-base font-normal"
              onClick={() => setDrawer("date")}
            >
              {dateLabel(form.spentOn)}
            </button>
          </div>
          <div className="welm-rule flex min-h-14 items-center justify-between gap-3 px-4">
            <label htmlFor="amount" className="shrink-0 text-base font-medium">
              Amount
            </label>
            <div className="flex min-w-0 items-center justify-end gap-2">
              <span className="flex items-baseline justify-end">
                <span className="text-base font-normal">{currencySymbol(form.currency)}</span>
                <input
                  id="amount"
                  inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                  autoComplete="off"
                  placeholder={minorExponent(form.currency) === 0 ? "0" : "0.00"}
                  value={form.amount}
                  onChange={(event) => onTotalChange(event.target.value)}
                  style={{ width: `${Math.min(12, Math.max((form.amount || (minorExponent(form.currency) === 0 ? "0" : "0.00")).length, 1))}ch` }}
                  className="bg-transparent text-base font-normal text-foreground outline-none placeholder:text-muted-foreground"
                />
              </span>
              <button
                type="button"
                className="h-8 shrink-0 rounded-full px-3 text-sm font-medium shadow-[inset_0_0_0_0.5px_var(--divider)]"
                onClick={() => {
                  setCurrencyQuery("");
                  setDrawer("currency");
                }}
              >
                {form.currency}
              </button>
            </div>
          </div>
        </div>

        {first && second ? (
          <div className={`${cardClass} mt-4 p-4`}>
            <p className="text-base font-medium">Split</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {[first, second].map((person, personIndex) => {
                const share = split?.[personIndex]?.shareCents ?? null;
                const firstPercent = split && amountMinor != null ? percentFromShare(split[0].shareCents, amountMinor) : form.percent;
                const percent = personIndex === 0 ? firstPercent : 100 - firstPercent;
                const filled = personIndex === 0;
                const editing = shareDraft?.id === person.id;
                const shareText = editing ? shareDraft.text : share == null ? "" : minorToInput(share, form.currency);
                return (
                  <div key={person.id} className="min-w-0">
                    <p className="mb-2 truncate text-base font-medium">{person.name}</p>
                    <div
                      className={`flex w-full items-center rounded-full px-3 py-1.5 text-sm font-medium tabular-nums ${
                        filled
                          ? "bg-foreground text-background"
                          : "text-foreground shadow-[inset_0_0_0_0.5px_var(--divider)]"
                      }`}
                    >
                      <span className="w-11 shrink-0 text-right">{percent}%</span>
                      <span className="mx-2 h-4 w-px shrink-0 bg-current opacity-40" />
                      <label className="ml-auto flex items-center">
                        <span className="shrink-0">{currencySymbol(form.currency)}</span>
                        <input
                          inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                          autoComplete="off"
                          aria-label={`${person.name}'s share`}
                          disabled={amountMinor == null}
                          placeholder={minorExponent(form.currency) === 0 ? "0" : "0.00"}
                          value={shareText}
                          onFocus={() => {
                            if (share != null) setShareDraft({ id: person.id, text: minorToInput(share, form.currency) });
                          }}
                          onBlur={() => setShareDraft(null)}
                          onChange={(event) => onShareChange(person.id, event.target.value)}
                          className="w-[6.5ch] bg-transparent text-right text-inherit outline-none placeholder:text-current placeholder:opacity-40"
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
            <SplitSlider
              value={split && amountMinor != null ? percentFromShare(split[0].shareCents, amountMinor) : form.percent}
              onChange={(percent) => {
                setShareDraft(null);
                setForm({
                  ...form,
                  percent,
                  firstShareMinor: amountMinor == null ? null : shareFromPercent(amountMinor, percent),
                });
              }}
              label={`${first.name}'s share of the expense`}
              valueText={`${form.percent}% ${first.name}, ${100 - form.percent}% ${second.name}`}
            />
          </div>
        ) : null}

        {form.id ? (
          <div className="mt-8">
            <p className="text-base font-medium">Controls</p>
            <div className="mt-3">
              {confirming ? (
                <Button
                  type="button"
                  variant="outline"
                  className={`${buttonClass} text-destructive!`}
                  onClick={() => void remove()}
                  disabled={busy}
                >
                  <Trash2 />
                  {busy ? "Removing…" : "Delete this expense"}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={iconButtonClass}
                  aria-label="Delete"
                  onClick={() => setConfirming(true)}
                  disabled={busy}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-2 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <Button type="button" className={ctaIconClass} aria-label="Close" onClick={onClose}>
            <X className="size-6" />
          </Button>
          <Button className={ctaButtonClass} type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      <Dialog
        open={drawer === "date"}
        onOpenChange={(open) => {
          if (!open) setDrawer(null);
        }}
      >
        <DialogContent className={sheetClass} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="font-heading text-[21px] font-bold">Date</DialogTitle>
            <DialogDescription>When this expense happened.</DialogDescription>
          </DialogHeader>
          <Input
            type="date"
            className={fieldClass}
            value={form.spentOn}
            aria-label="Date"
            onChange={(event) => setForm({ ...form, spentOn: event.target.value })}
          />
          <Button type="button" className={buttonClass} onClick={() => setDrawer(null)}>
            Done
          </Button>
        </DialogContent>
      </Dialog>

      <Dialog
        open={drawer === "currency"}
        onOpenChange={(open) => {
          if (!open) setDrawer(null);
        }}
      >
        <DialogContent className={sheetClass} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="font-heading text-[21px] font-bold">Currency</DialogTitle>
            <DialogDescription>This expense stays in the currency you pick.</DialogDescription>
          </DialogHeader>
          <Input
            value={currencyQuery}
            onChange={(event) => setCurrencyQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search currencies"
            className={fieldClass}
          />
          <div className="max-h-[min(50dvh,420px)] overflow-y-auto">
            {currencies.length === 0 ? (
              <p className="py-6 text-base text-muted-foreground">No currency matches “{currencyQuery.trim()}”.</p>
            ) : (
              currencies.map((currency, index) => {
                const selected = currency.code === form.currency;
                return (
                  <button
                    key={currency.code}
                    type="button"
                    onClick={() => chooseCurrency(currency.code)}
                    className={`flex w-full items-center justify-between gap-3 py-3 text-left ${
                      index === 0 ? "" : "welm-rule"
                    } ${selected ? "font-medium" : "font-normal"}`}
                  >
                    <span className="min-w-0">
                      <span className="block text-base">{currency.code}</span>
                      <span className="block truncate text-sm text-muted-foreground">{currencyName(currency.code)}</span>
                    </span>
                    {selected ? <span className="text-sm">Selected</span> : null}
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}

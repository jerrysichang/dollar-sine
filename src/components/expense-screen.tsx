"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { closeExpense, releaseAmountKeyboard, takeAmountKeyboard } from "@/lib/nav";
import { useVault } from "@/components/vault-provider";
import { Drawer, useDrawerClose } from "@/components/drawer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Selector } from "@/components/selector";
import { SplitSlider } from "@/components/slider";
import { buttonClass, cardClass, fieldClass, largeButtonClass, largeIconButtonClass, smallIconButtonClass } from "@/components/welm";
import {
  CURRENCIES,
  currencyName,
  isCurrency,
  minorExponent,
  formatDecimalEntry,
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

export function ExpenseScreen({ expenseId }: { expenseId?: string }) {
  const vault = useVault();
  const ledger = vault.status === "ready" ? vault.ledger : null;
  const missing = Boolean(ledger && expenseId && !ledger.expenses.some((expense) => expense.id === expenseId));

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col overflow-hidden px-4 pt-[max(1rem,env(safe-area-inset-top))]">
      {vault.status === "error" ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 pb-8">
          <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">The expense didn’t load</h1>
          <Button className={buttonClass} onClick={closeExpense}>
            Back to the tab
          </Button>
        </div>
      ) : missing ? (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 pb-8">
          <h1 className="welm-copy font-heading text-[28px] leading-[34px] font-bold">That expense is gone</h1>
          <p className="welm-copy text-base leading-[22px] font-normal text-muted-foreground">
            It was deleted, or it never belonged to this household.
          </p>
          <Button className={buttonClass} onClick={closeExpense}>
            Back to the tab
          </Button>
        </div>
      ) : !ledger ? (
        <div className="flex min-h-0 flex-1 flex-col justify-end pb-8" aria-live="polite">
          <p className="welm-copy font-heading text-[28px] leading-[34px] font-bold">Opening the expense…</p>
        </div>
      ) : (
        <ExpenseForm
          key={expenseId ?? "new"}
          ledger={ledger}
          draft={draftFor(ledger, expenseId)}
          onClose={closeExpense}
          onDone={closeExpense}
        />
      )}
    </div>
  );
}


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
  const vault = useVault();
  const [form, setForm] = useState(draft);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [drawer, setDrawer] = useState<"currency" | null>(null);
  const [currencyQuery, setCurrencyQuery] = useState("");
  const [shareDraft, setShareDraft] = useState<{ id: string; text: string } | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const people = orderedPeople(ledger.people);
  const first = people[0];
  const second = people[1];
  const amountMinor = parseMinor(form.amount, form.currency);
  const split = sharesFor(amountMinor, form.percent, form.firstShareMinor, first?.id, second?.id);
  useEffect(() => {
    if (draft.id) return;
    const field = amountRef.current;
    if (!field) return;
    const input = field;
    let placed = false;
    const place = () => {
      if (placed || !input.isConnected) return;
      const sheet = input.closest(".welm-page");
      const active = document.activeElement;
      if (sheet && active instanceof HTMLElement && sheet.contains(active) && active !== input) {
        placed = true;
        releaseAmountKeyboard();
        return;
      }
      takeAmountKeyboard(input);
      if (document.activeElement === input) placed = true;
    };
    // Keep the tap-primed keyboard on the bridge until the page is on screen.
    // Focusing the amount field while the page is still off to the side drops the keyboard on iOS.
    const page = input.closest(".welm-page");
    const restore = () => {
      if (document.activeElement === input) {
        placed = true;
        return;
      }
      placed = false;
      place();
    };
    const onEnd = (event: Event) => {
      if (!(event instanceof TransitionEvent)) return;
      if (event.target !== page || event.propertyName !== "transform") return;
      restore();
    };
    page?.addEventListener("transitionend", onEnd);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(restore, reduce ? 0 : 450);
    return () => {
      page?.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
      if (!placed) releaseAmountKeyboard();
    };
  }, [draft.id]);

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
    if (!form.description.trim()) {
      setError("Name the expense in a few words.");
      return;
    }
    if (otherShareMinor <= 0) {
      setError("");
      setBlocked(true);
      return;
    }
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
      await vault.saveExpense(payload, form.id);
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
      await vault.removeExpense(form.id);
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
    setCurrencyQuery("");
  }

  function onTotalChange(text: string) {
    text = formatDecimalEntry(form.amount, text, form.currency);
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
    const shownShare = split?.find((row) => row.personId === personId)?.shareCents;
    const previous = shareDraft?.id === personId
      ? shareDraft.text
      : shownShare == null
        ? ""
        : minorToInput(shownShare, form.currency);
    text = formatDecimalEntry(previous, text, form.currency);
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
    <form className="flex min-h-0 flex-1 flex-col" autoComplete="off" onSubmit={onSubmit}>
      <h1 className="welm-copy font-heading shrink-0 pt-2 pb-6 text-[28px] leading-[34px] font-bold">
        {form.id ? "Edit expense" : "Add expense"}
      </h1>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className={`${cardClass} overflow-hidden`}>
          <div className="flex min-h-14 items-center justify-between gap-3 px-4">
            <label htmlFor="txn-amount" className="shrink-0 text-base font-medium">
              Amount
            </label>
            <div className="flex min-w-0 items-center justify-end gap-2">
              <span className="flex items-baseline justify-end font-medium tabular-nums">
                <span className="text-base">{currencySymbol(form.currency)}</span>
                <input
                  ref={amountRef}
                  id="txn-amount"
                  name="txn-amount"
                  inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                  autoComplete="txn-amount"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Amount"
                  placeholder={minorExponent(form.currency) === 0 ? "0" : "0.00"}
                  value={form.amount}
                  onChange={(event) => onTotalChange(event.target.value)}
                  style={{ width: `${Math.min(12, Math.max((form.amount || (minorExponent(form.currency) === 0 ? "0" : "0.00")).length, 1))}ch` }}
                  className="bg-transparent text-right text-base text-foreground outline-none placeholder:text-muted-foreground"
                />
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="text-base font-normal">{form.currency}</span>
                <Button
                  type="button"
                  size="icon"
                  className={smallIconButtonClass}
                  aria-label="Choose currency"
                  onClick={() => {
                    setCurrencyQuery("");
                    setDrawer("currency");
                  }}
                >
                  <ChevronRight />
                </Button>
              </span>
            </div>
          </div>
          <div className="welm-rule flex min-h-14 items-center gap-4 px-4">
            <label htmlFor="txn-title" className="shrink-0 text-base font-medium">
              Name
            </label>
            <input
              id="txn-title"
              name="txn-title"
              value={form.description}
              autoComplete="txn-title"
              autoCorrect="on"
              autoCapitalize="sentences"
              spellCheck={false}
              enterKeyHint="done"
              aria-label="Expense title"
              placeholder="What was it"
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              className="min-w-0 flex-1 bg-transparent text-right text-base font-normal text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="welm-rule flex min-h-14 items-center justify-between gap-3 px-4 py-2">
            <span className="shrink-0 text-base font-medium">Paid by</span>
            <div className="w-[min(100%,9rem)]">
              <Selector
                size="small"
                onCard
                label="Paid by"
                value={form.paidBy}
                onChange={(paidBy) => setForm({ ...form, paidBy })}
                options={people.map((person) => ({
                  label: person.id === ledger.me.id ? "You" : person.name,
                  value: person.id,
                }))}
              />
            </div>
          </div>
          <div className="welm-rule flex min-h-14 items-center justify-between gap-4 px-4">
            <span className="shrink-0 text-base font-medium">Date</span>
            <label className="relative cursor-pointer text-base font-normal">
              {dateLabel(form.spentOn)}
              <input
                type="date"
                name="txn-date"
                autoComplete="txn-date"
                aria-label="Date"
                value={form.spentOn}
                onChange={(event) => {
                  if (event.target.value) setForm({ ...form, spentOn: event.target.value });
                }}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        {first && second ? (
          <div className={`${cardClass} mt-4 p-4`}>
            <div className="grid grid-cols-2 gap-3">
              {[first, second].map((person, personIndex) => {
                const share = split?.[personIndex]?.shareCents ?? null;
                const firstPercent = split && amountMinor != null ? percentFromShare(split[0].shareCents, amountMinor) : form.percent;
                const percent = personIndex === 0 ? firstPercent : 100 - firstPercent;
                const editing = shareDraft?.id === person.id;
                const shareText = editing ? shareDraft.text : share == null ? "" : minorToInput(share, form.currency);
                return (
                  <div key={person.id} className="min-w-0">
                    <p className="mb-2 truncate text-base font-medium">
                      {person.id === ledger.me.id ? "You" : person.name}
                    </p>
                    <div
                      className={`${personIndex === 0 ? "welm-thumb relative" : "welm-selector"} grid h-14 grid-cols-2 items-stretch overflow-hidden rounded-[16px] text-base font-medium text-foreground tabular-nums`}
                      data-size={personIndex === 0 ? undefined : "medium"}
                      data-on-card={personIndex === 0 ? undefined : ""}
                    >
                      <div className="flex items-center justify-center">
                        <span className="flex items-baseline text-2xl leading-none">
                          {percent}
                          <span className="text-sm leading-none">%</span>
                        </span>
                      </div>
                      <label className="welm-rule-v flex min-w-0 items-center justify-center px-2">
                        <span className="flex items-center justify-center">
                          <span className="shrink-0">{currencySymbol(form.currency)}</span>
                          <input
                            name={`txn-share-${personIndex}`}
                            inputMode={minorExponent(form.currency) === 0 ? "numeric" : "decimal"}
                            autoComplete={`txn-share-${personIndex}`}
                            autoCorrect="off"
                            spellCheck={false}
                            aria-label={person.id === ledger.me.id ? "Your share" : `${person.name}'s share`}
                            disabled={amountMinor == null}
                            placeholder={minorExponent(form.currency) === 0 ? "0" : "0.00"}
                            value={shareText}
                            onFocus={() => {
                              if (share != null) setShareDraft({ id: person.id, text: minorToInput(share, form.currency) });
                            }}
                            onBlur={() => setShareDraft(null)}
                            onChange={(event) => onShareChange(person.id, event.target.value)}
                            style={{
                              width: `${Math.min(8, Math.max((shareText || (minorExponent(form.currency) === 0 ? "0" : "0.00")).length, 1))}ch`,
                            }}
                            className="max-w-full bg-transparent text-right outline-none placeholder:text-muted-foreground"
                          />
                        </span>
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
              label={first.id === ledger.me.id ? "Your share of the expense" : `${first.name}'s share of the expense`}
              valueText={`${form.percent}% ${first.id === ledger.me.id ? "you" : first.name}, ${100 - form.percent}% ${second.id === ledger.me.id ? "you" : second.name}`}
            />
          </div>
        ) : null}

        {form.id ? (
          <div className="mt-8 flex justify-center">
            <Button
              type="button"
              className={buttonClass}
              onClick={() => {
                if (confirming) void remove();
                else setConfirming(true);
              }}
              disabled={busy}
            >
              {busy ? "Removing…" : confirming ? "Delete this expense" : "Delete"}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-2 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {error ? (
          <p className="welm-copy text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex items-center gap-3">
          <Button type="button" className={largeIconButtonClass} aria-label="Close" onClick={onClose}>
            <X className="size-6" />
          </Button>
          <Button className={largeButtonClass} type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>

      {blocked ? (
        <Drawer label="This isn’t shared" onClose={() => setBlocked(false)}>
          <div className="flex flex-col gap-2">
            <h2 className="font-heading text-[21px] font-bold">This isn’t shared</h2>
            <p className="text-base leading-[22px] font-normal">
              {form.paidBy === ledger.me.id ? "You" : people.find((person) => person.id === form.paidBy)?.name ?? "They"}{" "}
              paid this and {form.paidBy === ledger.me.id ? "are" : "is"} taking all of it. Give{" "}
              {(form.paidBy === first?.id ? second : first)?.id === ledger.me.id
                ? "you"
                : form.paidBy === first?.id
                  ? second?.name
                  : first?.name}{" "}
              some of the split, or it doesn’t change what anyone owes.
            </p>
          </div>
          <BlockedOk />
        </Drawer>
      ) : null}

      {drawer === "currency" ? (
        <Drawer label="Currency" onClose={() => setDrawer(null)}>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h2 className="font-heading text-[21px] font-bold">Currency</h2>
              <p className="text-base leading-[22px] font-normal">This expense stays in the currency you pick.</p>
            </div>
            <Input
              value={currencyQuery}
              onChange={(event) => setCurrencyQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search currencies"
              className={fieldClass}
            />
            <div className="max-h-[min(50dvh,420px)] touch-pan-y overflow-y-auto">
              {currencies.length === 0 ? (
                <p className="py-6 text-base text-muted-foreground">No currency matches “{currencyQuery.trim()}”.</p>
              ) : (
                currencies.map((currency, index) => {
                  const selected = currency.code === form.currency;
                  return (
                    <CurrencyChoice
                      key={currency.code}
                      selected={selected}
                      first={index === 0}
                      onPick={() => chooseCurrency(currency.code)}
                    >
                      <span className="min-w-0">
                        <span className="block text-base">{currency.code}</span>
                        <span className="block truncate text-sm text-muted-foreground">{currencyName(currency.code)}</span>
                      </span>
                      {selected ? <span className="text-sm">Selected</span> : null}
                    </CurrencyChoice>
                  );
                })
              )}
            </div>
          </div>
        </Drawer>
      ) : null}
    </form>
  );
}

function BlockedOk() {
  const close = useDrawerClose();
  return (
    <Button type="button" className={largeButtonClass} onClick={close}>
      OK
    </Button>
  );
}

function CurrencyChoice({
  selected,
  first,
  onPick,
  children,
}: {
  selected: boolean;
  first: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  const close = useDrawerClose();
  return (
    <button
      type="button"
      onClick={() => {
        onPick();
        close();
      }}
      className={`flex w-full items-center justify-between gap-3 py-3 text-left ${first ? "" : "welm-rule"} ${
        selected ? "font-medium" : "font-normal"
      }`}
    >
      {children}
    </button>
  );
}

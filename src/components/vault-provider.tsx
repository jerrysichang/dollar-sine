"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { latestPhoneCopy, rememberPhoneCopy, type PhoneCopy } from "@/lib/phone-copy";
import {
  createTab,
  forgetSession,
  listen,
  openTab,
  recordPayment,
  reloadTab,
  rememberPerson,
  removeExpense,
  removePayment,
  savedPersonId,
  savedPhrase,
  saveExpense,
  stopListening,
  viewLedger,
  VaultMissingError,
  type Expense,
  type Ledger,
  type Person,
  type Settlement,
  type VaultDoc,
} from "@/lib/vault";
import type { ExpenseInput } from "@/lib/expense";

type VaultState =
  | { status: "loading" }
  | { status: "gate"; error?: string }
  | { status: "setup" }
  | { status: "pick"; people: Person[] }
  | { status: "ready"; ledger: Ledger; phoneCopyAt?: string }
  | { status: "error"; phoneCopy: PhoneCopy | null };

type VaultContextValue = VaultState & {
  showSetup: () => void;
  showGate: () => void;
  create: (yourName: string, theirName: string, password: string) => Promise<void>;
  open: (password: string) => Promise<void>;
  choose: (personId: string) => void;
  signOut: () => void;
  retry: () => void;
  viewSavedCopy: () => void;
  saveExpense: (input: ExpenseInput, expenseId?: string) => Promise<void>;
  removeExpense: (expenseId: string) => Promise<void>;
  recordPayment: (amountMinor: number, currency: string) => Promise<void>;
  removePayment: (settlementId: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const VaultContext = createContext<VaultContextValue | null>(null);

export function useVault(): VaultContextValue {
  const value = useContext(VaultContext);
  if (!value) throw new Error("The tab isn't ready.");
  return value;
}

export function VaultProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<VaultState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const bodyRef = useRef<VaultDoc | null>(null);

  const publishRef = useRef<(body: VaultDoc) => void>(() => {});

  useEffect(() => {
    publishRef.current = (body) => {
      if (bodyRef.current && body.updatedAt < bodyRef.current.updatedAt) return;
      bodyRef.current = body;
      const ledger = viewLedger(body, savedPersonId());
      if (!ledger) {
        setState({ status: "pick", people: body.people });
        return;
      }
      rememberPhoneCopy(ledger);
      setState({ status: "ready", ledger });
    };
  });

  function watch() {
    listen(
      (body) => publishRef.current(body),
      () => setState({ status: "error", phoneCopy: latestPhoneCopy() }),
    );
  }

  useEffect(() => {
    const phrase = savedPhrase();
    if (!phrase) {
      const id = window.setTimeout(() => setState({ status: "gate" }), 0);
      return () => window.clearTimeout(id);
    }
    let cancelled = false;
    const onData = (body: VaultDoc) => publishRef.current(body);
    const onError = () => setState({ status: "error", phoneCopy: latestPhoneCopy() });
    openTab(phrase)
      .then((body) => {
        if (cancelled) return;
        onData(body);
        listen(onData, onError);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        forgetSession();
        if (error instanceof VaultMissingError) setState({ status: "gate", error: error.message });
        else setState({ status: "error", phoneCopy: latestPhoneCopy() });
      });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [attempt]);

  async function create(yourName: string, theirName: string, password: string) {
    const body = await createTab(yourName, theirName, password);
    publishRef.current(body);
    watch();
  }

  async function open(password: string) {
    const body = await openTab(password);
    publishRef.current(body);
    watch();
  }

  function choose(personId: string) {
    rememberPerson(personId);
    if (bodyRef.current) publishRef.current(bodyRef.current);
  }

  function requirePerson(): Person {
    if (state.status !== "ready") throw new Error("Open the tab first.");
    return state.ledger.me;
  }

  const value: VaultContextValue = {
    ...state,
    showSetup: () => setState({ status: "setup" }),
    showGate: () => setState({ status: "gate" }),
    create,
    open,
    choose,
    signOut: () => {
      forgetSession();
      bodyRef.current = null;
      setState({ status: "gate" });
    },
    retry: () => setAttempt((value) => value + 1),
    viewSavedCopy: () => {
      const copy = latestPhoneCopy();
      if (!copy) return;
      setState({ status: "ready", ledger: copy.ledger as Ledger, phoneCopyAt: copy.createdAt });
    },
    saveExpense: async (input, expenseId) => {
      publishRef.current(await saveExpense(requirePerson(), input, expenseId));
    },
    removeExpense: async (expenseId) => {
      publishRef.current(await removeExpense(requirePerson(), expenseId));
    },
    recordPayment: async (amountMinor, currency) => {
      publishRef.current(await recordPayment(requirePerson(), amountMinor, currency));
    },
    removePayment: async (settlementId) => {
      publishRef.current(await removePayment(requirePerson(), settlementId));
    },
    refresh: async () => {
      publishRef.current(await reloadTab());
    },
  };

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
}

export type { Expense, Ledger, Person, Settlement };

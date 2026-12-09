"use client";

import { useEffect, useState } from "react";
import { ExpenseScreen } from "@/components/expense-screen";
import { HouseholdApp } from "@/components/household-app";
import { useVault, VaultProvider } from "@/components/vault-provider";
import { expenseQuery } from "@/lib/nav";

function HomeSwitch() {
  const vault = useVault();
  const [expense, setExpense] = useState<string | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  const [present, setPresent] = useState(false);

  useEffect(() => {
    const sync = () => setExpense(expenseQuery());
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const signedIn = vault.status === "ready" || vault.status === "error";
  const open = expense !== null && signedIn;

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let inner = 0;
    if (!open) {
      let done = 0;
      const hide = window.setTimeout(() => {
        setPresent(false);
        done = window.setTimeout(() => setPanel(null), reduce ? 0 : 350);
      }, 0);
      return () => {
        window.clearTimeout(hide);
        window.clearTimeout(done);
      };
    }
    const mount = window.setTimeout(() => {
      setPanel(expense);
      if (reduce) {
        setPresent(true);
        return;
      }
      frame = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setPresent(true));
      });
    }, 0);
    return () => {
      window.clearTimeout(mount);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(inner);
    };
  }, [open, expense]);

  return (
    <>
      <HouseholdApp />
      {panel !== null ? (
        <div className="pointer-events-none fixed inset-0 z-50 flex justify-center">
          <div className={`welm-page pointer-events-auto h-dvh w-full max-w-md bg-background ${present ? "welm-page-in" : ""}`}>
            <ExpenseScreen expenseId={panel === "new" ? undefined : panel} />
          </div>
        </div>
      ) : null}
    </>
  );
}

export default function Home() {
  return (
    <VaultProvider>
      <HomeSwitch />
    </VaultProvider>
  );
}

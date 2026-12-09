"use client";

import { useEffect, useState } from "react";
import { ExpenseScreen } from "@/components/expense-screen";
import { HouseholdApp } from "@/components/household-app";
import { useVault, VaultProvider } from "@/components/vault-provider";
import { expenseQuery } from "@/lib/nav";

function HomeSwitch() {
  const vault = useVault();
  const [expense, setExpense] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setExpense(expenseQuery());
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const signedIn = vault.status === "ready" || vault.status === "error";
  if (expense !== null && signedIn) {
    return <ExpenseScreen expenseId={expense === "new" ? undefined : expense} />;
  }
  return <HouseholdApp />;
}

export default function Home() {
  return (
    <VaultProvider>
      <HomeSwitch />
    </VaultProvider>
  );
}

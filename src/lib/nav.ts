export function expenseQuery(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("expense");
}

export function openExpense(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("expense", id);
  window.history.pushState({}, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function closeExpense() {
  const url = new URL(window.location.href);
  url.searchParams.delete("expense");
  window.history.pushState({}, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

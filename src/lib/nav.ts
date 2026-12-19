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

let amountBridge: HTMLInputElement | null = null;

/** Focus a decimal field during the tap that opens Add expense, so iOS keeps the keyboard up. */
export function primeAmountKeyboard() {
  if (typeof document === "undefined") return;
  amountBridge?.remove();
  const bridge = document.createElement("input");
  bridge.inputMode = "decimal";
  bridge.setAttribute("aria-hidden", "true");
  bridge.tabIndex = -1;
  // iOS will not keep the keyboard for a fully transparent field, so the bridge stays barely visible.
  bridge.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.01;font-size:16px;border:0;padding:0;";
  document.body.appendChild(bridge);
  bridge.focus();
  amountBridge = bridge;
}

/** Move the keyboard into the amount field and highlight whatever is there. */
export function takeAmountKeyboard(field: HTMLInputElement) {
  field.focus({ preventScroll: true });
  const end = field.value.length;
  try {
    field.setSelectionRange(0, end);
  } catch {
    field.select();
  }
  if (document.activeElement !== field) return;
  amountBridge?.remove();
  amountBridge = null;
}

export function releaseAmountKeyboard() {
  amountBridge?.remove();
  amountBridge = null;
}

export const CURRENCIES = [
  { code: "USD", name: "US dollar", exponent: 2 },
  { code: "EUR", name: "Euro", exponent: 2 },
  { code: "GBP", name: "British pound", exponent: 2 },
  { code: "JPY", name: "Japanese yen", exponent: 0 },
  { code: "CNY", name: "Chinese yuan", exponent: 2 },
  { code: "AUD", name: "Australian dollar", exponent: 2 },
  { code: "CAD", name: "Canadian dollar", exponent: 2 },
  { code: "CHF", name: "Swiss franc", exponent: 2 },
  { code: "HKD", name: "Hong Kong dollar", exponent: 2 },
  { code: "SGD", name: "Singapore dollar", exponent: 2 },
  { code: "NZD", name: "New Zealand dollar", exponent: 2 },
  { code: "SEK", name: "Swedish krona", exponent: 2 },
  { code: "NOK", name: "Norwegian krone", exponent: 2 },
  { code: "DKK", name: "Danish krone", exponent: 2 },
  { code: "KRW", name: "South Korean won", exponent: 0 },
  { code: "INR", name: "Indian rupee", exponent: 2 },
  { code: "MXN", name: "Mexican peso", exponent: 2 },
  { code: "BRL", name: "Brazilian real", exponent: 2 },
  { code: "ZAR", name: "South African rand", exponent: 2 },
  { code: "AED", name: "UAE dirham", exponent: 2 },
  { code: "SAR", name: "Saudi riyal", exponent: 2 },
  { code: "THB", name: "Thai baht", exponent: 2 },
  { code: "TWD", name: "New Taiwan dollar", exponent: 2 },
  { code: "PLN", name: "Polish zloty", exponent: 2 },
  { code: "CZK", name: "Czech koruna", exponent: 2 },
  { code: "HUF", name: "Hungarian forint", exponent: 2 },
  { code: "TRY", name: "Turkish lira", exponent: 2 },
  { code: "ILS", name: "Israeli shekel", exponent: 2 },
  { code: "PHP", name: "Philippine peso", exponent: 2 },
  { code: "MYR", name: "Malaysian ringgit", exponent: 2 },
  { code: "IDR", name: "Indonesian rupiah", exponent: 2 },
  { code: "VND", name: "Vietnamese dong", exponent: 0 },
  { code: "CLP", name: "Chilean peso", exponent: 0 },
  { code: "COP", name: "Colombian peso", exponent: 2 },
  { code: "PEN", name: "Peruvian sol", exponent: 2 },
  { code: "ARS", name: "Argentine peso", exponent: 2 },
  { code: "EGP", name: "Egyptian pound", exponent: 2 },
  { code: "NGN", name: "Nigerian naira", exponent: 2 },
  { code: "KES", name: "Kenyan shilling", exponent: 2 },
  { code: "MAD", name: "Moroccan dirham", exponent: 2 },
  { code: "QAR", name: "Qatari riyal", exponent: 2 },
  { code: "KWD", name: "Kuwaiti dinar", exponent: 3 },
  { code: "BHD", name: "Bahraini dinar", exponent: 3 },
  { code: "OMR", name: "Omani rial", exponent: 3 },
  { code: "JOD", name: "Jordanian dinar", exponent: 3 },
  { code: "RON", name: "Romanian leu", exponent: 2 },
  { code: "ISK", name: "Icelandic krona", exponent: 0 },
  { code: "UAH", name: "Ukrainian hryvnia", exponent: 2 },
  { code: "PKR", name: "Pakistani rupee", exponent: 2 },
  { code: "BDT", name: "Bangladeshi taka", exponent: 2 },
  { code: "RUB", name: "Russian ruble", exponent: 2 },
] as const;

export type Currency = (typeof CURRENCIES)[number]["code"];

const BY_CODE = new Map(CURRENCIES.map((currency) => [currency.code, currency]));

export const MAX_MAJOR = 250_000;

export function isCurrency(value: string): value is Currency {
  return BY_CODE.has(value as Currency);
}

export function minorExponent(currency: string): number {
  return BY_CODE.get(currency as Currency)?.exponent ?? 2;
}

export function currencyName(currency: string): string {
  return BY_CODE.get(currency as Currency)?.name ?? currency;
}

export function parseMinor(input: string, currency: string, allowZero = false): number | null {
  const digits = minorExponent(currency);
  const cleaned = input.replace(/[\s,$€£¥₩]/g, "");
  if (cleaned === "") return null;
  const pattern = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{0,${digits}})?$`);
  if (!pattern.test(cleaned)) return null;
  const scale = 10 ** digits;
  const [whole, fraction = ""] = cleaned.split(".");
  const minor = Number(whole) * scale + Number(fraction.padEnd(digits, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  if (minor / scale > MAX_MAJOR) return null;
  if (minor < 0 || (minor === 0 && !allowZero)) return null;
  return minor;
}

/**
 * Dollar entry. Digits stay in the units place, so 12 is 12 and cents need a
 * typed decimal point. Extra decimal places are dropped. Whole-unit currencies
 * keep digits only.
 */
export function formatDollarEntry(next: string, currency: string): string {
  const exponent = minorExponent(currency);
  if (exponent === 0) return next.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  let cleaned = next.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  if (dot !== -1) {
    const whole = cleaned.slice(0, dot).replace(/\./g, "");
    const fraction = cleaned.slice(dot + 1).replace(/\./g, "").slice(0, exponent);
    cleaned = `${whole}.${fraction}`;
  }
  if (cleaned === "" || cleaned === ".") return cleaned === "." ? "0." : "";
  const [whole, fraction] = cleaned.split(".");
  const normalized = (whole.replace(/^0+(?=\d)/, "") || "0") + (fraction == null ? "" : `.${fraction}`);
  const candidate = normalized.endsWith(".") ? normalized.slice(0, -1) : normalized;
  if (candidate !== "" && parseMinor(candidate, currency, true) == null && Number(candidate) > MAX_MAJOR) {
    return formatDollarEntry(next.slice(0, -1), currency);
  }
  return normalized;
}

export function minorToInput(minor: number, currency: string): string {
  const digits = minorExponent(currency);
  const scale = 10 ** digits;
  const whole = Math.trunc(Math.abs(minor) / scale);
  if (digits === 0) return String(whole);
  const fraction = String(Math.abs(minor) % scale).padStart(digits, "0");
  return `${whole}.${fraction}`;
}

export function formatMoney(minor: number, currency: string): string {
  const digits = minorExponent(currency);
  const amount = minor / 10 ** digits;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: isCurrency(currency) ? currency : "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

export function formatSigned(minor: number, currency: string): string {
  if (minor === 0) return formatMoney(0, currency);
  const sign = minor > 0 ? "+" : "−";
  return `${sign}${formatMoney(Math.abs(minor), currency)}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function dateInRange(value: string): boolean {
  if (!isIsoDate(value)) return false;
  const today = new Date();
  const newest = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 2));
  const oldest = new Date(Date.UTC(today.getUTCFullYear() - 10, today.getUTCMonth(), today.getUTCDate()));
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date >= oldest && date <= newest;
}

export function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

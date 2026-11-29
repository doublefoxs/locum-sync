export type FinanceMonthBounds = { from: string; to: string };
export type FinanceDateRange = { from: string; to: string };

export function financeMonthBounds(month: string): FinanceMonthBounds {
  const [year, monthNumber] = month.split("-").map(Number);
  const from = new Date(Date.UTC(year, monthNumber - 1, 1));
  const to = new Date(Date.UTC(year, monthNumber, 1));
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

export function financeIsDateKey(value: string): boolean {
  if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

export function financeShiftDays(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function financeShiftMonths(value: string, months: number): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, lastDay));
  return date.toISOString().slice(0, 10);
}

export function financeMonthRange(month: string): FinanceDateRange {
  const bounds = financeMonthBounds(month);
  return { from: bounds.from, to: financeShiftDays(bounds.to, -1) };
}

export function financeTodayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function financeCurrentMonth(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function financeDefaultRange(date = new Date()): FinanceDateRange {
  return financeMonthRange(financeCurrentMonth(date));
}

export type FinanceCsvRow = {
  id: string;
  staffName: string;
  profession: string | null;
  phone: string | null;
  rosterName: string;
  unitName: string;
  slotDate: string;
  startTime: string;
  endTime: string;
  amountNgn: number;
  status: string;
  signInAt: string | null;
  signOutAt: string | null;
  flagged: boolean;
  flagReason: string | null;
  bankName: string | null;
  accountName: string | null;
  accountNumber: string | null;
  paymentReference: string | null;
  note: string | null;
  confirmedAt: string | null;
  paidAt: string | null;
};

const CSV_HEADERS = [
  "Payment ID",
  "Staff",
  "Profession",
  "Phone",
  "Roster",
  "Unit",
  "Date",
  "Start",
  "End",
  "Amount (NGN)",
  "Status",
  "Signed in",
  "Signed out",
  "Flagged",
  "Flag reason",
  "Bank name",
  "Account name",
  "Account number",
  "Reference",
  "Note",
  "Confirmed at",
  "Paid at",
];

export function csvCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function financeCsv(rows: FinanceCsvRow[]): string {
  const lines = rows.map((row) =>
    [
      row.id,
      row.staffName,
      row.profession,
      row.phone,
      row.rosterName,
      row.unitName,
      row.slotDate,
      row.startTime,
      row.endTime,
      row.amountNgn,
      row.status,
      row.signInAt,
      row.signOutAt,
      row.flagged,
      row.flagReason,
      row.bankName,
      row.accountName,
      row.accountNumber,
      row.paymentReference,
      row.note,
      row.confirmedAt,
      row.paidAt,
    ]
      .map((value) => csvCell(value))
      .join(","),
  );
  return [CSV_HEADERS.join(","), ...lines].join("\r\n");
}

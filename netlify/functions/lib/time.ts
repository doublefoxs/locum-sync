import { addMinutes } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export function zonedStart(
  date: string,
  time: string,
  timeZone: string,
): Date {
  return fromZonedTime(`${date}T${time}:00`, timeZone);
}

export function endAt(start: Date, minutes: number): Date {
  return addMinutes(start, minutes);
}

export function displayTime(iso: string, timeZone: string): string {
  return formatInTimeZone(new Date(iso), timeZone, "h:mm a");
}

export function displayDate(iso: string, timeZone: string): string {
  return formatInTimeZone(new Date(iso), timeZone, "EEE d MMM");
}

export function displayDateTime(iso: string, timeZone: string): string {
  return formatInTimeZone(new Date(iso), timeZone, "EEE d MMM, h:mm a");
}

export function monthBounds(month: string): { from: string; to: string } {
  const [year, monthNumber] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const last = new Date(Date.UTC(year, monthNumber, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  };
}

export function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function overlaps(
  aStart: string | Date,
  aEnd: string | Date,
  bStart: string | Date,
  bEnd: string | Date,
): boolean {
  return (
    new Date(aStart).getTime() < new Date(bEnd).getTime() &&
    new Date(bStart).getTime() < new Date(aEnd).getTime()
  );
}

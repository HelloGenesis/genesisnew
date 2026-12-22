/**
 * WORKLOAD (Genesis, 21 Dec 2026) — pure rules for the planner. Weeks start on
 * Monday (Asia/Kolkata). Hours are stored as tenths. Available = capacity −
 * leave and holidays; utilisation = booked work / available, and undefined
 * (never a divide-by-zero) when nothing is available.
 */

import { istDay } from "./schedule";

/** Monday (YYYY-MM-DD) of the week a business day falls in. */
export function weekOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

export const thisWeek = (now = new Date()) => weekOf(istDay(now));

export function addWeeks(week: string, n: number): string {
  return new Date(Date.parse(`${week}T00:00:00Z`) + n * 7 * 86_400_000).toISOString().slice(0, 10);
}

export const toTenths = (hours: number) => Math.round(hours * 10);
export const hoursOf = (tenths: number) => tenths / 10;

export type Booking = { userId: string; weekStart: string; kind: string; tenths: number; tentative: boolean; projectId: string | null };

export type WeekLoad = {
  capacity: number;
  away: number;
  available: number;
  booked: number;
  tentative: number;
  /** Hours over what's available (0 if none). */
  over: number;
  /** booked / available, or null when nothing is available. */
  utilisation: number | null;
};

/** One person's week, in hours. */
export function weekLoad(weeklyHours: number, bookings: Booking[]): WeekLoad {
  const sum = (xs: Booking[]) => xs.reduce((n, b) => n + b.tenths, 0) / 10;
  const away = Math.min(weeklyHours, sum(bookings.filter((b) => b.kind !== "WORK")));
  const available = Math.max(0, weeklyHours - away);
  const work = bookings.filter((b) => b.kind === "WORK");
  const booked = sum(work.filter((b) => !b.tentative));
  const tentative = sum(work.filter((b) => b.tentative));
  return { capacity: weeklyHours, away, available, booked, tentative, over: Math.max(0, booked - available), utilisation: available > 0 ? booked / available : null };
}

/** What adding `hours` to a week would do, for the warning before saving. */
export function wouldOverload(weeklyHours: number, bookings: Booking[], add: { hours: number; kind: string; tentative: boolean }) {
  const extra: Booking = { userId: "", weekStart: "", kind: add.kind, tenths: toTenths(add.hours), tentative: add.tentative, projectId: null };
  const after = weekLoad(weeklyHours, [...bookings, extra]);
  const before = weekLoad(weeklyHours, bookings);
  return after.over > before.over ? after.over : 0;
}

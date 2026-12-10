// <input type="time"> values <-> minutes after midnight. Times past midnight (a late close) wrap.

export function toHHMM(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function fromHHMM(value: string): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** A close at or before the open time is the next day (a late-night store). */
export const closeAfter = (open: number, closeClock: number) => (closeClock <= open ? closeClock + 1440 : closeClock);

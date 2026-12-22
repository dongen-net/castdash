const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes since midnight, or null when the text is not a valid HH:MM time. */
export function parseTime(value: string): number | null {
  const match = TIME_PATTERN.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function minutesInTimeZone(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const read = (type: 'hour' | 'minute'): number => Number(parts.find((p) => p.type === type)?.value);
  return read('hour') * 60 + read('minute');
}

/** The end is exclusive. A start after the end spans midnight; equal times mean the whole day. */
export function isInWindow(minutes: number, start: number, end: number): boolean {
  if (start === end) return true;
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

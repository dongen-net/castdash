import { isRecord, numberOrNull } from './json';

export interface CostsState {
  stale: boolean;
  eurPerHour: number | null;
  todayEur: number | null;
  houseW: number | null;
  aircoW: number | null;
  actual: number | null;
  forecast: number | null;
  lastYear: number | null;
}

/** Passes on only what the page shows: the endpoint behind it is reachable with nothing but the Hub key. */
export function toCostsState(summary: unknown): CostsState | null {
  if (!isRecord(summary)) return null;
  const now = isRecord(summary['now']) ? summary['now'] : {};
  const period = isRecord(summary['period']) ? summary['period'] : {};
  // Cost Monitor answers with the month when it gets no period; those totals must never appear as today's.
  const total = isRecord(summary['total']) && period['kind'] === 'day' ? summary['total'] : {};
  return {
    stale: summary['stale'] === true,
    eurPerHour: numberOrNull(now['eurPerHour']),
    todayEur: numberOrNull(now['todayEur']),
    houseW: numberOrNull(now['houseW']),
    aircoW: numberOrNull(now['aircoW']),
    actual: numberOrNull(total['actual']),
    forecast: numberOrNull(total['forecast']),
    lastYear: numberOrNull(total['lastYear']),
  };
}

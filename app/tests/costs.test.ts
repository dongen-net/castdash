import { toCostsState } from '../lib/costs';
import { daySummary } from './fixtures';

describe('toCostsState', () => {
  it('passes on only what the page shows', () => {
    expect(toCostsState(daySummary)).toEqual({
      stale: false, eurPerHour: 0.25, todayEur: 4.6, houseW: 769, aircoW: 472, actual: 4.6, forecast: 8.64, lastYear: 7.95,
      actualDeltaPct: 8.4, parts: [{ key: 'electricity', eur: 2.34 }, { key: 'gas', eur: 0.64 }],
    });
  });

  it('keeps the totals when there is no live measurement', () => {
    expect(toCostsState({ ...daySummary, stale: true, now: null })).toMatchObject({ stale: true, eurPerHour: null, actual: 4.6 });
  });

  it('never shows the totals of another period as today', () => {
    expect(toCostsState({ ...daySummary, period: { kind: 'month' } })).toMatchObject({ actual: null, forecast: null, lastYear: null, actualDeltaPct: null, parts: [], todayEur: 4.6 });
  });

  it('skips parts it cannot read', () => {
    expect(toCostsState({ ...daySummary, parts: [{ key: 'gas', eur: null }, null, { key: 'water', eur: 0.3 }] })?.parts).toEqual([{ key: 'water', eur: 0.3 }]);
  });

  it.each([null, undefined, 'text', []])('returns null for %p', (summary) => {
    expect(toCostsState(summary)).toBeNull();
  });
});

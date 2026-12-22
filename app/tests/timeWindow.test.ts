import { isInWindow, minutesInTimeZone, parseTime } from '../lib/timeWindow';

const at = (time: string): number => {
  const minutes = parseTime(time);
  if (minutes === null) throw new Error(`invalid time in test: ${time}`);
  return minutes;
};
const inWindow = (now: string, start: string, end: string): boolean => isInWindow(at(now), at(start), at(end));

describe('parseTime', () => {
  it.each([['00:00', 0], ['07:00', 420], ['23:59', 1439], [' 07:30 ', 450]])('reads %s', (text, minutes) => {
    expect(parseTime(text)).toBe(minutes);
  });

  it.each(['24:00', '7:00', '07:60', '0700', '', 'undefined'])('rejects "%s"', (text) => {
    expect(parseTime(text)).toBeNull();
  });
});

describe('isInWindow', () => {
  it.each([['06:59', false], ['07:00', true], ['22:59', true], ['23:00', false]])('07:00-23:00 at %s: %s', (now, expected) => {
    expect(inWindow(now, '07:00', '23:00')).toBe(expected);
  });

  it.each([['21:59', false], ['22:00', true], ['00:00', true], ['05:59', true], ['06:00', false], ['12:00', false]])(
    '22:00-06:00 spans midnight at %s: %s',
    (now, expected) => {
      expect(inWindow(now, '22:00', '06:00')).toBe(expected);
    },
  );

  it('treats equal times as the whole day', () => {
    expect(inWindow('03:00', '07:00', '07:00')).toBe(true);
  });
});

describe('minutesInTimeZone', () => {
  it('follows summer and winter time', () => {
    expect(minutesInTimeZone(new Date('2026-12-22T06:00:00Z'), 'Europe/Amsterdam')).toBe(420);
    expect(minutesInTimeZone(new Date('2026-07-01T05:00:00Z'), 'Europe/Amsterdam')).toBe(420);
  });

  it('counts midnight as zero', () => {
    expect(minutesInTimeZone(new Date('2026-12-21T23:00:00Z'), 'Europe/Amsterdam')).toBe(0);
  });
});

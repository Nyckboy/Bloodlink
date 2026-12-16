import { classifyForecast, forecastStock, forecastWeek } from './forecast';

const now = new Date('2026-12-16T12:00:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

/** One movement per day for `days` days. */
function daily(perDay: number, days: number, from = 0) {
  return Array.from({ length: days }, (_, i) => ({ delta: perDay, at: daysAgo(from + i + 0.5) }));
}

describe('forecastStock', () => {
  it('is stable without movements or when collections cover use', () => {
    expect(forecastStock(10, [], now)).toEqual({
      dailyNeed: 0,
      daysLeft: null,
      emptyOn: null,
      status: 'STABLE'
    });
    expect(forecastStock(10, [...daily(-3, 28), ...daily(3, 28)], now).status).toBe('STABLE');
  });

  it('computes days left from a steady consumption', () => {
    // 2 bags a day net, every day of the last 28 days
    const f = forecastStock(10, daily(-2, 28), now);
    expect(f.dailyNeed).toBe(2);
    expect(f.daysLeft).toBe(5);
    expect(f.emptyOn).toBe('2026-12-21');
    expect(f.status).toBe('SHORTAGE_SOON');
  });

  it('weighs the last 7 days twice as much as the last 28', () => {
    // Quiet for 3 weeks, then 4 bags a day this week: recent 4/day, long 1/day -> (8 + 1) / 3 = 3
    const f = forecastStock(30, daily(-4, 7), now);
    expect(f.dailyNeed).toBe(3);
    expect(f.daysLeft).toBe(10);
    expect(f.status).toBe('WATCH');
  });

  it('ignores movements older than 28 days or in the future', () => {
    const f = forecastStock(
      10,
      [
        { delta: -100, at: daysAgo(40) },
        { delta: -100, at: daysAgo(-1) }
      ],
      now
    );
    expect(f.status).toBe('STABLE');
  });

  it('classifies days left', () => {
    expect(classifyForecast(0)).toBe('SHORTAGE_SOON');
    expect(classifyForecast(7)).toBe('WATCH');
    expect(classifyForecast(14)).toBe('OK');
    expect(classifyForecast(null)).toBe('STABLE');
  });

  it('gives the same week number within a week', () => {
    expect(forecastWeek(new Date('2026-12-16T00:00:00Z'))).toBe(
      forecastWeek(new Date('2026-12-16T23:00:00Z'))
    );
  });
});

import { describe, expect, it } from 'vitest';
import { dayAt, localDay, moveMonth } from './calendar';

describe('POS calendar', () => {
  it('uses the local date on both sides of UTC midnight', () => {
    expect(localDay(new Date(2026, 0, 1, 0, 1))).toBe('2026-01-01');
    expect(localDay(new Date(2026, 0, 1, 23, 59))).toBe('2026-01-01');
  });

  it('clamps month navigation and leap birthdays', () => {
    expect(localDay(moveMonth(dayAt(2024, 0, 31), 1))).toBe('2024-02-29');
    expect(localDay(moveMonth(dayAt(2024, 1, 29), 12))).toBe('2025-02-28');
    expect(localDay(moveMonth(dayAt(2025, 2, 31), -1))).toBe('2025-02-28');
  });

  it('crosses year boundaries in either direction', () => {
    expect(localDay(moveMonth(dayAt(2026, 11, 31), 1))).toBe('2027-01-31');
    expect(localDay(moveMonth(dayAt(2026, 0, 1), -1))).toBe('2025-12-01');
  });
});

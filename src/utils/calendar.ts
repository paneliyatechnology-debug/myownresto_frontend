const two = (n: number) => String(n).padStart(2, '0');

export function localDay(date = new Date()) {
  return String(date.getFullYear()).padStart(4, '0') + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());
}

// Calendar arithmetic uses local noon to avoid crossing a day boundary at DST changes.
export function dayAt(year: number, month: number, day: number) {
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year, month, day);
  return date;
}

export function moveMonth(date: Date, amount: number) {
  const year = date.getFullYear();
  const month = date.getMonth() + amount;
  const last = dayAt(year, month + 1, 0).getDate();
  return dayAt(year, month, Math.min(date.getDate(), last));
}

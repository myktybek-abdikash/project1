// Логика «предыдущего рабочего дня» по ТЗ:
//   во вторник обрабатываются выписки за понедельник,
//   в понедельник — за пятницу, субботу и воскресенье.

export function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatRu(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Возвращает массив ISO-дат предыдущего рабочего дня (включая выходные,
 * которые к нему «прилипают»).
 *   вт–сб  → [вчера]
 *   вс     → [пятница, суббота]  (следующая обработка в вс не по ТЗ, но не ломаемся)
 *   пн     → [пятница, суббота, воскресенье]
 */
export function previousBusinessDays(today = new Date()) {
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const dow = base.getDay(); // 0 = вс, 1 = пн, ...
  let daysBack;
  if (dow === 1) daysBack = 3;      // пн → пт, сб, вс
  else if (dow === 0) daysBack = 2; // вс → пт, сб
  else daysBack = 1;                // вт–сб → вчера
  const dates = [];
  for (let i = daysBack; i >= 1; i--) {
    // календарная арифметика (а не −i×24ч): не ломается при переходе на летнее время
    dates.push(toIsoDate(new Date(base.getFullYear(), base.getMonth(), base.getDate() - i)));
  }
  return dates;
}

/**
 * Pure helpers for turning availability strings into free time slots.
 * Shared by the Graph calendar tools and the Outlook desktop server.
 */

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Wall-clock times are handled as if they were UTC so no local
// timezone conversion happens; Graph already returns times in `timeZone`.
function parseLocal(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value || '');
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
}

function formatLocal(date) {
  return date.toISOString().slice(0, 16);
}

function parseHHMM(value, fallback) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  return m ? (+m[1]) * 60 + (+m[2]) : fallback;
}

/**
 * Pure slot calculation, exported for tests.
 * @param {string[]} views - availabilityView strings, one per person ('0' = free)
 * @param {Date} rangeStart - wall-clock start (as UTC Date)
 * @param {number} interval - minutes per character in the views
 */
function computeFreeSlots(views, rangeStart, interval, { workdayStartMin, workdayEndMin, includeWeekends, minDuration }) {
  const length = Math.max(0, ...views.map(v => v.length));
  const slots = [];
  let current = null;

  const close = () => {
    if (current && (current.end - current.start) / 60000 >= minDuration) slots.push(current);
    current = null;
  };

  for (let i = 0; i < length; i++) {
    const slotStart = new Date(rangeStart.getTime() + i * interval * 60000);
    const slotEnd = new Date(slotStart.getTime() + interval * 60000);
    const minuteOfDay = slotStart.getUTCHours() * 60 + slotStart.getUTCMinutes();
    const day = slotStart.getUTCDay();
    const inHours = minuteOfDay >= workdayStartMin && minuteOfDay + interval <= workdayEndMin;
    const workingDay = includeWeekends || (day !== 0 && day !== 6);
    const free = views.every(v => (v[i] || '0') === '0');

    if (inHours && workingDay && free) {
      if (current && current.end.getTime() === slotStart.getTime()) {
        current.end = slotEnd;
      } else {
        close();
        current = { start: slotStart, end: slotEnd };
      }
    } else {
      close();
    }
  }
  close();
  return slots;
}

module.exports = { DAY_NAMES, parseLocal, formatLocal, parseHHMM, computeFreeSlots };

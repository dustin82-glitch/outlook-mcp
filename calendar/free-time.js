/**
 * Find free time slots in your calendar (and optionally other people's)
 * using the Graph getSchedule API.
 */
const { callGraphAPI } = require('../utils/graph-api');
const { ensureAuthenticated } = require('../auth');
const { DEFAULT_TIMEZONE } = require('../config');
const { textResponse, errorResponse } = require('../utils/tool-response');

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

async function handleFindFreeTime(args) {
  const {
    startDateTime,
    endDateTime,
    durationMinutes = 30,
    attendees = [],
    workdayStart = '09:00',
    workdayEnd = '17:00',
    includeWeekends = false,
    timeZone = DEFAULT_TIMEZONE,
    intervalMinutes = 30
  } = args;

  const rangeStart = parseLocal(startDateTime) || (() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  })();
  const rangeEnd = parseLocal(endDateTime) || new Date(rangeStart.getTime() + 7 * 24 * 3600000);
  if (rangeEnd <= rangeStart) return textResponse("endDateTime must be after startDateTime.");
  if ((rangeEnd - rangeStart) > 62 * 24 * 3600000) return textResponse("The range can be at most 62 days.");

  const interval = [5, 10, 15, 30, 60].includes(intervalMinutes) ? intervalMinutes : 30;

  try {
    const accessToken = await ensureAuthenticated();
    const me = await callGraphAPI(accessToken, 'GET', 'me', null, { $select: 'mail,userPrincipalName' });
    const myAddress = me.mail || me.userPrincipalName;
    const others = (Array.isArray(attendees) ? attendees : String(attendees).split(','))
      .map(a => String(a).trim()).filter(Boolean);
    const schedules = [myAddress, ...others.filter(a => a.toLowerCase() !== String(myAddress).toLowerCase())];

    const response = await callGraphAPI(accessToken, 'POST', 'me/calendar/getSchedule', {
      schedules,
      startTime: { dateTime: formatLocal(rangeStart) + ':00', timeZone },
      endTime: { dateTime: formatLocal(rangeEnd) + ':00', timeZone },
      availabilityViewInterval: interval
    });

    const results = response.value || [];
    const problems = results.filter(r => r.error).map(r => `${r.scheduleId}: ${r.error.message || r.error.responseCode}`);
    const views = results.filter(r => !r.error && typeof r.availabilityView === 'string').map(r => r.availabilityView);
    if (!views.length) {
      return textResponse(`Could not read any calendars.${problems.length ? '\n' + problems.join('\n') : ''}`);
    }

    const slots = computeFreeSlots(views, rangeStart, interval, {
      workdayStartMin: parseHHMM(workdayStart, 9 * 60),
      workdayEndMin: parseHHMM(workdayEnd, 17 * 60),
      includeWeekends,
      minDuration: durationMinutes
    });

    const who = schedules.length > 1 ? `you and ${schedules.length - 1} other(s)` : 'you';
    if (!slots.length) {
      return textResponse(`No free slots of ${durationMinutes}+ minutes for ${who} between ${formatLocal(rangeStart)} and ${formatLocal(rangeEnd)} (${timeZone}).`);
    }

    const lines = slots.map(s => {
      const mins = Math.round((s.end - s.start) / 60000);
      return `- ${DAY_NAMES[s.start.getUTCDay()]} ${formatLocal(s.start).replace('T', ' ')} to ${formatLocal(s.end).slice(11)} (${mins} min)`;
    });
    const warn = problems.length ? `\n\nCould not check: ${problems.join('; ')}` : '';
    return textResponse(`Free slots for ${who} (${timeZone}, ${workdayStart}-${workdayEnd}${includeWeekends ? ', incl. weekends' : ', weekdays'}):\n\n${lines.join('\n')}${warn}`);
  } catch (error) {
    return errorResponse('finding free time', error);
  }
}

module.exports = { handleFindFreeTime, computeFreeSlots, parseLocal };

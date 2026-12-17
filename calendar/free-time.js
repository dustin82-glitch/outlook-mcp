/**
 * Find free time slots in your calendar (and optionally other people's)
 * using the Graph getSchedule API.
 */
const { callGraphAPI } = require('../utils/graph-api');
const { ensureAuthenticated } = require('../auth');
const { DEFAULT_TIMEZONE } = require('../config');
const { textResponse, errorResponse } = require('../utils/tool-response');

const { DAY_NAMES, parseLocal, formatLocal, parseHHMM, computeFreeSlots } = require('../utils/free-slots');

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

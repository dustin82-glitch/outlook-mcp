/**
 * Update (reschedule / edit) an existing calendar event
 */
const { callGraphAPI } = require('../utils/graph-api');
const { ensureAuthenticated } = require('../auth');
const { DEFAULT_TIMEZONE } = require('../config');
const { textResponse, errorResponse } = require('../utils/tool-response');

function toDateTimeTimeZone(value, fallbackTz) {
  if (value && typeof value === 'object') {
    return { dateTime: value.dateTime, timeZone: value.timeZone || fallbackTz };
  }
  return { dateTime: value, timeZone: fallbackTz };
}

async function handleUpdateEvent(args) {
  const { eventId, subject, start, end, timeZone, location, body, attendees, isOnlineMeeting, reminderMinutesBeforeStart } = args;

  if (!eventId) return textResponse("Event ID (eventId) is required.");

  const tz = timeZone || DEFAULT_TIMEZONE;
  const patch = {};
  if (subject !== undefined) patch.subject = subject;
  if (start !== undefined) patch.start = toDateTimeTimeZone(start, tz);
  if (end !== undefined) patch.end = toDateTimeTimeZone(end, tz);
  if (location !== undefined) patch.location = { displayName: location };
  if (body !== undefined) patch.body = { contentType: "HTML", content: body };
  if (Array.isArray(attendees)) {
    patch.attendees = attendees.map(address => ({ emailAddress: { address }, type: "required" }));
  }
  if (isOnlineMeeting !== undefined) patch.isOnlineMeeting = isOnlineMeeting;
  if (reminderMinutesBeforeStart !== undefined) {
    patch.isReminderOn = true;
    patch.reminderMinutesBeforeStart = reminderMinutesBeforeStart;
  }

  if (!Object.keys(patch).length) {
    return textResponse("Nothing to update. Provide at least one field to change (subject, start, end, location, body, attendees, isOnlineMeeting, reminderMinutesBeforeStart).");
  }

  try {
    const accessToken = await ensureAuthenticated();
    const updated = await callGraphAPI(accessToken, 'PATCH', `me/events/${eventId}`, patch);
    const when = updated.start ? `\nWhen: ${updated.start.dateTime} to ${updated.end.dateTime} (${updated.start.timeZone})` : '';
    return textResponse(`Event '${updated.subject || subject || eventId}' updated (${Object.keys(patch).join(', ')}).${when}`);
  } catch (error) {
    return errorResponse('updating event', error);
  }
}

module.exports = handleUpdateEvent;

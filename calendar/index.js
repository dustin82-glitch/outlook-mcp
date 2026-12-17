/**
 * Calendar module for Outlook MCP server
 */
const handleListEvents = require('./list');
const handleDeclineEvent = require('./decline');
const handleCreateEvent = require('./create');
const handleCancelEvent = require('./cancel');
const handleDeleteEvent = require('./delete');
const handleUpdateEvent = require('./update');
const { handleFindFreeTime } = require('./free-time');

// Calendar tool definitions
const calendarTools = [
  {
    name: "list-events",
    description: "Lists upcoming events from your calendar",
    inputSchema: {
      type: "object",
      properties: {
        count: {
          type: "number",
          description: "Number of events to retrieve (default: 10, max: 50)"
        },
        startDateTime: {
          type: "string",
          description: "ISO 8601 start date/time for the query range (default: now)"
        },
        endDateTime: {
          type: "string",
          description: "ISO 8601 end date/time for the query range (default: startDateTime + 30 days)"
        }
      },
      required: []
    },
    handler: handleListEvents
  },
  {
    name: "decline-event",
    description: "Declines a calendar event",
    inputSchema: {
      type: "object",
      properties: {
        eventId: {
          type: "string",
          description: "The ID of the event to decline"
        },
        comment: {
          type: "string",
          description: "Optional comment for declining the event"
        }
      },
      required: ["eventId"]
    },
    handler: handleDeclineEvent
  },
  {
    name: "create-event",
    description: "Creates a new calendar event",
    inputSchema: {
      type: "object",
      properties: {
        subject: {
          type: "string",
          description: "The subject of the event"
        },
        start: {
          type: "string",
          description: "The start time of the event in ISO 8601 format"
        },
        end: {
          type: "string",
          description: "The end time of the event in ISO 8601 format"
        },
        attendees: {
          type: "array",
          items: {
            type: "string"
          },
          description: "List of attendee email addresses"
        },
        body: {
          type: "string",
          description: "Optional body content for the event"
        },
        location: {
          type: "string",
          description: "Optional location (room or address)"
        },
        isOnlineMeeting: {
          type: "boolean",
          description: "Set to true to add a Teams meeting link"
        },
        isAllDay: {
          type: "boolean",
          description: "Set to true for an all-day event (start and end must be midnight, end is the day after the last day)"
        },
        showAs: {
          type: "string",
          description: "How the time shows on your calendar",
          enum: ["free", "tentative", "busy", "oof", "workingElsewhere"]
        },
        reminderMinutesBeforeStart: {
          type: "number",
          description: "Minutes before the start to show a reminder (e.g. 1440 for one day before a deadline)"
        }
      },
      required: ["subject", "start", "end"]
    },
    handler: handleCreateEvent
  },
  {
    name: "cancel-event",
    description: "Cancels a calendar event",
    inputSchema: {
      type: "object",
      properties: {
        eventId: {
          type: "string",
          description: "The ID of the event to cancel"
        },
        comment: {
          type: "string",
          description: "Optional comment for cancelling the event"
        }
      },
      required: ["eventId"]
    },
    handler: handleCancelEvent
  },
  {
    name: "delete-event",
    description: "Deletes a calendar event",
    inputSchema: {
      type: "object",
      properties: {
        eventId: {
          type: "string",
          description: "The ID of the event to delete"
        }
      },
      required: ["eventId"]
    },
    handler: handleDeleteEvent
  },
  {
    name: "update-event",
    description: "Updates an existing calendar event: reschedule it or change its subject, location, body, attendees, Teams link or reminder. Only the fields you pass are changed.",
    inputSchema: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "The ID of the event to update" },
        subject: { type: "string", description: "New subject" },
        start: { type: "string", description: "New start time in ISO 8601 format (local time in timeZone)" },
        end: { type: "string", description: "New end time in ISO 8601 format (local time in timeZone)" },
        timeZone: { type: "string", description: "Time zone for start/end (default: the server's default time zone)" },
        location: { type: "string", description: "New location" },
        body: { type: "string", description: "New body content (replaces the existing body)" },
        attendees: { type: "array", items: { type: "string" }, description: "Full new attendee list (replaces the existing list)" },
        isOnlineMeeting: { type: "boolean", description: "Add (true) or remove (false) a Teams meeting link" },
        reminderMinutesBeforeStart: { type: "number", description: "Minutes before the start to show a reminder" }
      },
      required: ["eventId"]
    },
    handler: handleUpdateEvent
  },
  {
    name: "find-free-time",
    description: "Finds free time slots in your calendar within working hours. Pass attendees to find times when you and they are all free. Useful for scheduling meetings and blocking time to work on deadlines.",
    inputSchema: {
      type: "object",
      properties: {
        startDateTime: { type: "string", description: "Start of the search range, local date/time in ISO 8601 (default: today 00:00)" },
        endDateTime: { type: "string", description: "End of the search range, local date/time in ISO 8601 (default: start + 7 days, max 62 days)" },
        durationMinutes: { type: "number", description: "Minimum length of a free slot in minutes (default: 30)" },
        attendees: { type: "array", items: { type: "string" }, description: "Other people's email addresses to check (same organization)" },
        workdayStart: { type: "string", description: "Start of working hours, HH:MM (default: 09:00)" },
        workdayEnd: { type: "string", description: "End of working hours, HH:MM (default: 17:00)" },
        includeWeekends: { type: "boolean", description: "Include Saturdays and Sundays (default: false)" },
        timeZone: { type: "string", description: "Time zone for the range and results (default: the server's default time zone)" },
        intervalMinutes: { type: "number", description: "Slot granularity: 5, 10, 15, 30 or 60 (default: 30)" }
      },
      required: []
    },
    handler: handleFindFreeTime
  }
];

module.exports = {
  calendarTools,
  handleListEvents,
  handleDeclineEvent,
  handleCreateEvent,
  handleCancelEvent,
  handleDeleteEvent,
  handleUpdateEvent,
  handleFindFreeTime
};

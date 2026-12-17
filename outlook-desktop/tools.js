/**
 * MCP tool definitions for the Outlook desktop (COM) server.
 */
const { runOutlookAction } = require('./bridge');
const { DAY_NAMES, parseLocal, formatLocal, parseHHMM, computeFreeSlots } = require('../utils/free-slots');

const text = t => ({ content: [{ type: 'text', text: t }] });

function formatEmailLine(e, i) {
  const flags = [e.unread ? 'UNREAD' : null, e.importance === 'high' ? 'HIGH' : null, e.attachments ? `${e.attachments} attachment(s)` : null]
    .filter(Boolean).join(', ');
  return `${i + 1}. ${e.received} | ${e.from} <${e.fromAddress || ''}>\n   Subject: ${e.subject}${flags ? `\n   [${flags}]` : ''}\n   ${e.preview || ''}\n   ID: ${e.id}`;
}

function formatEvent(e, i) {
  const when = e.allDay ? `${e.start.slice(0, 10)} (all day)` : `${e.start.replace('T', ' ')} to ${e.end.slice(11)}`;
  const day = DAY_NAMES[new Date(`${e.start.slice(0, 10)}T00:00:00Z`).getUTCDay()];
  const extras = [
    e.location ? `Location: ${e.location}` : null,
    e.meeting ? `Organizer: ${e.organizer}; response: ${e.response}` : null,
    e.busy !== 'busy' ? `Shows as: ${e.busy}` : null
  ].filter(Boolean).join('\n   ');
  return `${i + 1}. ${day} ${when} | ${e.subject}${extras ? `\n   ${extras}` : ''}\n   ID: ${e.id}`;
}

function wrap(fn) {
  return async args => {
    try {
      return await fn(args || {});
    } catch (error) {
      return text(`Outlook error: ${error.message}`);
    }
  };
}

const call = (action, args) => runOutlookAction(action, args);

const recipientsProps = {
  to: { type: 'string', description: 'Comma-separated recipient email addresses' },
  cc: { type: 'string', description: 'Comma-separated CC addresses' },
  bcc: { type: 'string', description: 'Comma-separated BCC addresses' }
};

const eventProps = {
  subject: { type: 'string', description: 'Event subject' },
  start: { type: 'string', description: 'Start, local time, ISO 8601 (e.g. 2026-12-18T09:00)' },
  end: { type: 'string', description: 'End, local time, ISO 8601' },
  location: { type: 'string', description: 'Location' },
  body: { type: 'string', description: 'Notes / description (plain text)' },
  isAllDay: { type: 'boolean', description: 'All-day event (start and end at midnight; end is the day after the last day)' },
  showAs: { type: 'string', enum: ['free', 'tentative', 'busy', 'oof', 'workingElsewhere'], description: 'How the time shows on your calendar' },
  reminderMinutesBeforeStart: { type: 'number', description: 'Reminder, in minutes before the start (e.g. 1440 for one day)' },
  categories: { type: 'string', description: 'Outlook categories, comma-separated' }
};

const tools = [
  {
    name: 'outlook-status',
    description: 'Checks the connection to Outlook and shows which mailbox the tools are using and which other mailboxes are in the profile',
    inputSchema: { type: 'object', properties: {} },
    handler: wrap(async () => {
      const r = await call('whoami', {});
      const using = r.usingProfileDefault
        ? `Could not find a mailbox for ${r.address}; using the profile default "${r.mailbox}". Set OUTLOOK_MAILBOX to choose one.`
        : `Using mailbox "${r.mailbox}" (${r.address}).`;
      return text(`Connected to Outlook ${r.outlookVersion} as ${r.name}.\n${using}\nMailboxes in this profile: ${(r.stores || []).join(', ')}`);
    })
  },
  {
    name: 'list-emails',
    description: 'Lists recent emails in a folder (newest first)',
    inputSchema: {
      type: 'object',
      properties: {
        folder: { type: 'string', description: "Folder: inbox (default), sent, drafts, deleted, junk, or a folder name" },
        count: { type: 'number', description: 'How many (default 20, max 100)' },
        unreadOnly: { type: 'boolean', description: 'Only unread emails' },
        sinceDays: { type: 'number', description: 'Only emails received in the last N days (0 = today)' }
      }
    },
    handler: wrap(async args => {
      const r = await call('list-emails', args);
      if (!r.emails.length) return text(`No emails found in ${r.folder}.`);
      return text(`${r.emails.length} email(s) in ${r.folder}:\n\n${r.emails.map(formatEmailLine).join('\n\n')}`);
    })
  },
  {
    name: 'search-emails',
    description: 'Searches emails by text, sender, subject, date, unread or attachments',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Text to find in subject, sender name or body' },
        from: { type: 'string', description: 'Sender name or address contains' },
        subject: { type: 'string', description: 'Subject contains' },
        folder: { type: 'string', description: 'Folder to search (default inbox)' },
        sinceDays: { type: 'number', description: 'Only the last N days' },
        unreadOnly: { type: 'boolean', description: 'Only unread' },
        hasAttachments: { type: 'boolean', description: 'Only emails with attachments' },
        count: { type: 'number', description: 'Max results (default 20, max 100)' }
      }
    },
    handler: wrap(async args => {
      const r = await call('search-emails', args);
      if (!r.emails.length) return text('No matching emails.');
      return text(`${r.emails.length} match(es) in ${r.folder}:\n\n${r.emails.map(formatEmailLine).join('\n\n')}`);
    })
  },
  {
    name: 'read-email',
    description: 'Reads the full text of an email by ID',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Email ID' } }, required: ['id'] },
    handler: wrap(async args => {
      const e = await call('read-email', args);
      const att = e.attachmentNames && e.attachmentNames.length ? `\nAttachments: ${e.attachmentNames.join(', ')}` : '';
      return text(`From: ${e.from} <${e.fromAddress || ''}>\nTo: ${e.to}${e.cc ? `\nCC: ${e.cc}` : ''}\nDate: ${e.received}\nSubject: ${e.subject}${att}\n\n${e.body}`);
    })
  },
  {
    name: 'mark-as-read',
    description: 'Marks an email as read or unread',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, isRead: { type: 'boolean', description: 'true = read (default), false = unread' } },
      required: ['id']
    },
    handler: wrap(async args => {
      const r = await call('mark-as-read', args);
      return text(`Marked as ${r.unread ? 'unread' : 'read'}.`);
    })
  },
  {
    name: 'send-email',
    description: 'Sends a new email from your Outlook account',
    inputSchema: {
      type: 'object',
      properties: {
        ...recipientsProps,
        subject: { type: 'string' },
        body: { type: 'string', description: 'Plain text, or HTML if isHtml is true' },
        isHtml: { type: 'boolean' },
        importance: { type: 'string', enum: ['low', 'normal', 'high'] }
      },
      required: ['to', 'subject', 'body']
    },
    handler: wrap(async args => {
      const r = await call('send-email', args);
      return text(`Email sent: "${r.subject}".`);
    })
  },
  {
    name: 'draft-email',
    description: 'Saves a new email to Drafts without sending it',
    inputSchema: {
      type: 'object',
      properties: {
        ...recipientsProps,
        subject: { type: 'string' },
        body: { type: 'string' },
        isHtml: { type: 'boolean' },
        importance: { type: 'string', enum: ['low', 'normal', 'high'] }
      }
    },
    handler: wrap(async args => {
      const r = await call('draft-email', args);
      return text(`Draft saved: "${r.subject}".\nDraft ID: ${r.id}`);
    })
  },
  {
    name: 'reply-email',
    description: 'Replies (or replies all) to an email, keeping the thread. Use draftOnly to save to Drafts instead of sending.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID of the email to reply to' },
        body: { type: 'string', description: 'Reply text, added above the quoted original' },
        replyAll: { type: 'boolean' },
        cc: { type: 'string', description: 'Extra CC addresses' },
        draftOnly: { type: 'boolean', description: 'Save as draft instead of sending' }
      },
      required: ['id', 'body']
    },
    handler: wrap(async args => {
      const r = await call('reply-email', args);
      return text(r.draft ? `Reply saved to Drafts: "${r.subject}".\nDraft ID: ${r.id}` : `Reply sent: "${r.subject}".`);
    })
  },
  {
    name: 'forward-email',
    description: 'Forwards an email with its attachments. Use draftOnly to save to Drafts instead of sending.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        to: { type: 'string', description: 'Comma-separated recipients' },
        comment: { type: 'string', description: 'Note added above the forwarded email' },
        draftOnly: { type: 'boolean' }
      },
      required: ['id', 'to']
    },
    handler: wrap(async args => {
      const r = await call('forward-email', args);
      return text(r.draft ? `Forward saved to Drafts: "${r.subject}".\nDraft ID: ${r.id}` : `Forwarded: "${r.subject}".`);
    })
  },
  {
    name: 'list-attachments',
    description: "Lists an email's attachments",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    handler: wrap(async args => {
      const r = await call('list-attachments', args);
      if (!r.attachments.length) return text('This email has no attachments.');
      return text(r.attachments.map(a => `${a.index}. ${a.name} (${Math.round(a.size / 1024)} KB)`).join('\n'));
    })
  },
  {
    name: 'read-attachment',
    description: 'Reads a text-based attachment (txt, csv, md, json, xml, ics, log, html) by its number from list-attachments',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Email ID' }, index: { type: 'number', description: 'Attachment number (1-based)' } },
      required: ['id', 'index']
    },
    handler: wrap(async args => {
      const r = await call('read-attachment', args);
      if (r.text == null) return text(`${r.name}: ${r.note}`);
      return text(`${r.name}${r.truncated ? ' (truncated)' : ''}:\n\n${r.text}`);
    })
  },
  {
    name: 'list-events',
    description: 'Lists calendar events (including recurring ones) in a date range. Use this for "what\'s my schedule" questions.',
    inputSchema: {
      type: 'object',
      properties: {
        startDateTime: { type: 'string', description: 'Range start, local ISO 8601 (default: today 00:00)' },
        endDateTime: { type: 'string', description: 'Range end, local ISO 8601 (default: start + 7 days)' },
        count: { type: 'number', description: 'Max events (default 50, max 200)' }
      }
    },
    handler: wrap(async args => {
      const r = await call('list-events', args);
      if (!r.events.length) return text(`No events between ${r.start} and ${r.end}.`);
      return text(`${r.events.length} event(s) between ${r.start} and ${r.end}:\n\n${r.events.map(formatEvent).join('\n\n')}`);
    })
  },
  {
    name: 'create-event',
    description: 'Creates a calendar event. If attendees are given it becomes a meeting and invitations are sent.',
    inputSchema: {
      type: 'object',
      properties: { ...eventProps, attendees: { type: 'array', items: { type: 'string' }, description: 'Attendee email addresses (sends invites)' } },
      required: ['subject', 'start', 'end']
    },
    handler: wrap(async args => {
      const r = await call('create-event', args);
      return text(`Created "${r.event.subject}" ${r.event.start.replace('T', ' ')} to ${r.event.end.replace('T', ' ')}${r.invited ? `, invitations sent to ${r.invited}` : ''}.\nEvent ID: ${r.id}`);
    })
  },
  {
    name: 'update-event',
    description: 'Changes an existing event (time, subject, location, notes, reminder, or adds attendees). For meetings you organize, an update is sent to attendees unless sendUpdate is false.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Event ID' },
        ...eventProps,
        attendees: { type: 'array', items: { type: 'string' }, description: 'Attendees to add' },
        sendUpdate: { type: 'boolean', description: 'Send the update to attendees (default true)' }
      },
      required: ['id']
    },
    handler: wrap(async args => {
      const r = await call('update-event', args);
      return text(`Updated "${r.event.subject}" (${r.event.start.replace('T', ' ')} to ${r.event.end.replace('T', ' ')})${r.updateSent ? '; update sent to attendees' : ''}.`);
    })
  },
  {
    name: 'delete-event',
    description: 'Deletes an event. For a meeting you organize, a cancellation is sent to attendees.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    handler: wrap(async args => {
      const r = await call('delete-event', args);
      return text(`Deleted "${r.subject}".`);
    })
  },
  {
    name: 'respond-event',
    description: 'Accepts, tentatively accepts or declines a meeting invitation',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Event ID' },
        response: { type: 'string', enum: ['accept', 'tentative', 'decline'] },
        comment: { type: 'string', description: 'Optional message to the organizer' },
        sendResponse: { type: 'boolean', description: 'Send the response to the organizer (default true)' }
      },
      required: ['id', 'response']
    },
    handler: wrap(async args => {
      const r = await call('respond-event', args);
      return text(`Responded "${r.responded}" to "${r.subject}".`);
    })
  },
  {
    name: 'find-free-time',
    description: 'Finds free slots within working hours in your calendar, optionally shared with colleagues (same organization). Good for scheduling meetings or blocking time before deadlines.',
    inputSchema: {
      type: 'object',
      properties: {
        startDateTime: { type: 'string', description: 'Range start, local ISO 8601 (default: now)' },
        endDateTime: { type: 'string', description: 'Range end (default: start + 7 days, max 28 days)' },
        durationMinutes: { type: 'number', description: 'Minimum slot length (default 30)' },
        attendees: { type: 'array', items: { type: 'string' }, description: "Colleagues' email addresses" },
        workdayStart: { type: 'string', description: 'HH:MM (default 08:30)' },
        workdayEnd: { type: 'string', description: 'HH:MM (default 17:00)' },
        includeWeekends: { type: 'boolean' },
        intervalMinutes: { type: 'number', description: '15 or 30 (default 30)' }
      }
    },
    handler: wrap(args => findFreeTime(args))
  }
];

async function findFreeTime(args, run = call) {
  const interval = args.intervalMinutes === 15 ? 15 : 30;
  const now = new Date();
  const nowLocal = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes()));
  let rangeStart = parseLocal(args.startDateTime) || nowLocal;
  // Round up to the next slot boundary.
  const step = interval * 60000;
  rangeStart = new Date(Math.ceil(rangeStart.getTime() / step) * step);
  const rangeEnd = parseLocal(args.endDateTime) || new Date(rangeStart.getTime() + 7 * 86400000);
  if (rangeEnd <= rangeStart) return text('endDateTime must be after startDateTime.');
  if (rangeEnd - rangeStart > 28 * 86400000) return text('The range can be at most 28 days.');

  const midnight = new Date(Date.UTC(rangeStart.getUTCFullYear(), rangeStart.getUTCMonth(), rangeStart.getUTCDate()));
  const r = await run('free-busy', {
    startDate: formatLocal(midnight),
    intervalMinutes: interval,
    attendees: Array.isArray(args.attendees) ? args.attendees : (args.attendees ? String(args.attendees).split(',').map(s => s.trim()) : [])
  });

  const offset = Math.round((rangeStart - midnight) / step);
  const length = Math.round((rangeEnd - rangeStart) / step);
  const ok = r.schedules.filter(s => typeof s.view === 'string' && s.view.length);
  const failed = r.schedules.filter(s => s.error || !s.view);
  if (!ok.length) return text(`Could not read free/busy information.${failed.length ? ' ' + failed.map(f => `${f.who}: ${f.error || 'no data'}`).join('; ') : ''}`);

  const views = ok.map(s => s.view.slice(offset, offset + length));
  const slots = computeFreeSlots(views, rangeStart, interval, {
    workdayStartMin: parseHHMM(args.workdayStart, 8 * 60 + 30),
    workdayEndMin: parseHHMM(args.workdayEnd, 17 * 60),
    includeWeekends: !!args.includeWeekends,
    minDuration: args.durationMinutes || 30
  });

  const who = ok.length > 1 ? `you and ${ok.length - 1} other(s)` : 'you';
  const warn = failed.length ? `\n\nCould not check: ${failed.map(f => f.who).join(', ')}` : '';
  if (!slots.length) return text(`No free slots of ${args.durationMinutes || 30}+ minutes for ${who} in that range.${warn}`);
  const lines = slots.map(s => `- ${DAY_NAMES[s.start.getUTCDay()]} ${formatLocal(s.start).replace('T', ' ')} to ${formatLocal(s.end).slice(11)} (${Math.round((s.end - s.start) / 60000)} min)`);
  return text(`Free slots for ${who}:\n\n${lines.join('\n')}${warn}`);
}

module.exports = { tools, findFreeTime, formatEmailLine, formatEvent };

const handleUpdateEvent = require('../../calendar/update');
const { DEFAULT_TIMEZONE } = require('../../config');
const { callGraphAPI } = require('../../utils/graph-api');
const { ensureAuthenticated } = require('../../auth');

jest.mock('../../utils/graph-api');
jest.mock('../../auth');

describe('update-event', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureAuthenticated.mockResolvedValue('token');
    callGraphAPI.mockResolvedValue({ subject: 'Standup' });
  });

  test('requires an event id', async () => {
    const res = await handleUpdateEvent({ subject: 'x' });
    expect(res.content[0].text).toMatch(/eventId/);
  });

  test('requires at least one field', async () => {
    const res = await handleUpdateEvent({ eventId: 'e1' });
    expect(res.content[0].text).toMatch(/Nothing to update/);
    expect(callGraphAPI).not.toHaveBeenCalled();
  });

  test('patches only the given fields', async () => {
    await handleUpdateEvent({ eventId: 'e1', start: '2026-01-05T10:00:00', end: '2026-01-05T10:30:00', location: 'Room 2' });
    const [, method, path, patch] = callGraphAPI.mock.calls[0];
    expect(method).toBe('PATCH');
    expect(path).toBe('me/events/e1');
    expect(patch).toEqual({
      start: { dateTime: '2026-01-05T10:00:00', timeZone: DEFAULT_TIMEZONE },
      end: { dateTime: '2026-01-05T10:30:00', timeZone: DEFAULT_TIMEZONE },
      location: { displayName: 'Room 2' }
    });
  });

  test('sets a reminder', async () => {
    await handleUpdateEvent({ eventId: 'e1', reminderMinutesBeforeStart: 1440 });
    expect(callGraphAPI.mock.calls[0][3]).toEqual({ isReminderOn: true, reminderMinutesBeforeStart: 1440 });
  });
});

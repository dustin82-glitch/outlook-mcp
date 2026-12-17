const { findFreeTime, formatEmailLine, formatEvent, tools } = require('../../outlook-desktop/tools');

describe('outlook desktop tools', () => {
  test('exposes the expected tools', () => {
    const names = tools.map(t => t.name);
    for (const n of ['list-emails', 'search-emails', 'read-email', 'send-email', 'reply-email', 'forward-email',
      'list-events', 'create-event', 'update-event', 'delete-event', 'respond-event', 'find-free-time']) {
      expect(names).toContain(n);
    }
    for (const t of tools) expect(t.inputSchema.type).toBe('object');
  });

  test('formats an email line', () => {
    const line = formatEmailLine({ received: '2026-12-17T09:30', from: 'Bob', fromAddress: 'bob@x.com', subject: 'Hi', unread: true, importance: 'high', attachments: 2, preview: 'p', id: 'id1' }, 0);
    expect(line).toMatch(/1\. 2026-12-17T09:30 \| Bob <bob@x.com>/);
    expect(line).toMatch(/UNREAD, HIGH, 2 attachment\(s\)/);
    expect(line).toMatch(/ID: id1/);
  });

  test('formats an event with weekday', () => {
    const line = formatEvent({ start: '2026-12-18T10:00', end: '2026-12-18T11:00', subject: 'Standup', busy: 'busy', id: 'e1' }, 0);
    expect(line).toMatch(/Fri 2026-12-18 10:00 to 11:00 \| Standup/);
  });

  test('find-free-time slices the free/busy string from the range start', async () => {
    // Free/busy from Mon 2026-01-05 00:00 in 30-minute slots. Busy 09:00-10:00 only.
    const view = '0'.repeat(18) + '22' + '0'.repeat(28);
    const run = jest.fn().mockResolvedValue({ schedules: [{ who: 'me@x.com', view }] });
    const res = await findFreeTime({ startDateTime: '2026-01-05T08:30', endDateTime: '2026-01-05T12:00' }, run);
    expect(run).toHaveBeenCalledWith('free-busy', expect.objectContaining({ startDate: '2026-01-05T00:00', intervalMinutes: 30 }));
    const t = res.content[0].text;
    expect(t).toMatch(/Mon 2026-01-05 08:30 to 09:00 \(30 min\)/);
    expect(t).toMatch(/Mon 2026-01-05 10:00 to 12:00 \(120 min\)/);
  });

  test('find-free-time needs everyone free and reports failures', async () => {
    const run = jest.fn().mockResolvedValue({ schedules: [
      { who: 'me@x.com', view: '0'.repeat(48) },
      { who: 'boss@x.com', view: '0'.repeat(20) + '2'.repeat(28) },
      { who: 'nobody@x.com', error: 'not found' }
    ] });
    const res = await findFreeTime({ startDateTime: '2026-01-05T09:00', endDateTime: '2026-01-05T17:00', attendees: ['boss@x.com', 'nobody@x.com'] }, run);
    const t = res.content[0].text;
    expect(t).toMatch(/you and 1 other/);
    expect(t).toMatch(/09:00 to 10:00/);
    expect(t).not.toMatch(/10:00 to 1[1-7]/);
    expect(t).toMatch(/Could not check: nobody@x.com/);
  });

  test('find-free-time rejects long ranges', async () => {
    const res = await findFreeTime({ startDateTime: '2026-01-01T00:00', endDateTime: '2026-03-01T00:00' }, jest.fn());
    expect(res.content[0].text).toMatch(/at most 28 days/);
  });
});

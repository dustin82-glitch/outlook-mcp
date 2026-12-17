const { handleFindFreeTime, computeFreeSlots, parseLocal } = require('../../calendar/free-time');
const { callGraphAPI } = require('../../utils/graph-api');
const { ensureAuthenticated } = require('../../auth');

jest.mock('../../utils/graph-api');
jest.mock('../../auth');

const opts = { workdayStartMin: 9 * 60, workdayEndMin: 17 * 60, includeWeekends: false, minDuration: 30 };

describe('computeFreeSlots', () => {
  // Monday 2026-01-05, 60-minute slots from 08:00
  const start = parseLocal('2026-01-05T08:00');

  test('keeps only working hours and merges adjacent free slots', () => {
    // 08 09 10 11 12 13 14 15 16 17
    const view = '0' + '00' + '2' + '000' + '1' + '00';
    const slots = computeFreeSlots([view], start, 60, opts);
    expect(slots.map(s => [s.start.toISOString().slice(11, 16), s.end.toISOString().slice(11, 16)])).toEqual([
      ['09:00', '11:00'],
      ['12:00', '15:00'],
      ['16:00', '17:00']
    ]);
  });

  test('requires everyone to be free', () => {
    const me = '0000000000';
    const other = '0020000000';
    const slots = computeFreeSlots([me, other], start, 60, opts);
    expect(slots[0].start.toISOString().slice(11, 16)).toBe('09:00');
    expect(slots[0].end.toISOString().slice(11, 16)).toBe('10:00');
    expect(slots[1].start.toISOString().slice(11, 16)).toBe('11:00');
  });

  test('drops slots shorter than the minimum duration', () => {
    const view = '0' + '0' + '2' + '0' + '2' + '0000';
    const slots = computeFreeSlots([view], start, 60, { ...opts, minDuration: 120 });
    expect(slots).toHaveLength(1);
    expect(slots[0].start.toISOString().slice(11, 16)).toBe('13:00');
  });

  test('skips weekends unless asked', () => {
    const sat = parseLocal('2026-01-10T09:00');
    expect(computeFreeSlots(['0000'], sat, 60, opts)).toHaveLength(0);
    expect(computeFreeSlots(['0000'], sat, 60, { ...opts, includeWeekends: true })).toHaveLength(1);
  });
});

describe('handleFindFreeTime', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureAuthenticated.mockResolvedValue('token');
  });

  test('queries getSchedule for me and attendees and lists slots', async () => {
    callGraphAPI
      .mockResolvedValueOnce({ mail: 'me@corp.com' })
      .mockResolvedValueOnce({ value: [
        { scheduleId: 'me@corp.com', availabilityView: '0022' },
        { scheduleId: 'boss@corp.com', availabilityView: '0000' }
      ] });

    const res = await handleFindFreeTime({
      startDateTime: '2026-01-05T09:00',
      endDateTime: '2026-01-05T11:00',
      attendees: ['boss@corp.com'],
      timeZone: 'UTC'
    });

    const [, method, path, body] = callGraphAPI.mock.calls[1];
    expect(method).toBe('POST');
    expect(path).toBe('me/calendar/getSchedule');
    expect(body.schedules).toEqual(['me@corp.com', 'boss@corp.com']);
    expect(body.availabilityViewInterval).toBe(30);
    expect(res.content[0].text).toMatch(/Mon 2026-01-05 09:00 to 10:00 \(60 min\)/);
  });

  test('rejects an inverted range', async () => {
    const res = await handleFindFreeTime({ startDateTime: '2026-01-05', endDateTime: '2026-01-04' });
    expect(res.content[0].text).toMatch(/after/);
  });
});

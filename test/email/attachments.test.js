const { handleListAttachments, handleReadAttachment, isTextAttachment } = require('../../email/attachments');
const { callGraphAPI } = require('../../utils/graph-api');
const { ensureAuthenticated } = require('../../auth');

jest.mock('../../utils/graph-api');
jest.mock('../../auth');

const b64 = s => Buffer.from(s, 'utf8').toString('base64');

describe('attachments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureAuthenticated.mockResolvedValue('token');
  });

  test('lists attachments', async () => {
    callGraphAPI.mockResolvedValue({ value: [{ id: 'a1', name: 'notes.txt', contentType: 'text/plain', size: 2048 }] });
    const res = await handleListAttachments({ id: 'm1' });
    expect(res.content[0].text).toMatch(/notes\.txt/);
    expect(res.content[0].text).toMatch(/2\.0 KB/);
    expect(res.content[0].text).toMatch(/a1/);
  });

  test('handles no attachments', async () => {
    callGraphAPI.mockResolvedValue({ value: [] });
    const res = await handleListAttachments({ id: 'm1' });
    expect(res.content[0].text).toMatch(/no attachments/);
  });

  test('reads a text attachment', async () => {
    callGraphAPI.mockResolvedValue({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: 'data.csv', contentType: 'text/csv', size: 10, contentBytes: b64('a,b\n1,2')
    });
    const res = await handleReadAttachment({ id: 'm1', attachmentId: 'a1' });
    expect(res.content[0].text).toMatch(/a,b\n1,2/);
  });

  test('does not dump binary attachments', async () => {
    callGraphAPI.mockResolvedValue({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: 'scan.pdf', contentType: 'application/pdf', size: 10, contentBytes: b64('%PDF')
    });
    const res = await handleReadAttachment({ id: 'm1', attachmentId: 'a1' });
    expect(res.content[0].text).toMatch(/can't be shown as text/);
    expect(res.content[0].text).not.toMatch(/%PDF/);
  });

  test('detects text attachments by type or extension', () => {
    expect(isTextAttachment({ contentType: 'application/json', name: 'x' })).toBe(true);
    expect(isTextAttachment({ contentType: 'application/octet-stream', name: 'x.md' })).toBe(true);
    expect(isTextAttachment({ contentType: 'image/png', name: 'x.png' })).toBe(false);
  });
});

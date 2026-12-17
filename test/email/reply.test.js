const { handleReplyEmail, handleForwardEmail } = require('../../email/reply');
const { callGraphAPI } = require('../../utils/graph-api');
const { ensureAuthenticated } = require('../../auth');

jest.mock('../../utils/graph-api');
jest.mock('../../auth');

describe('reply-email', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureAuthenticated.mockResolvedValue('token');
    callGraphAPI.mockResolvedValue({});
  });

  test('requires id and body', async () => {
    expect((await handleReplyEmail({ body: 'x' })).content[0].text).toMatch(/ID is required/);
    expect((await handleReplyEmail({ id: 'm1' })).content[0].text).toMatch(/body is required/);
    expect(callGraphAPI).not.toHaveBeenCalled();
  });

  test('sends a reply', async () => {
    await handleReplyEmail({ id: 'm1', body: 'Thanks' });
    expect(callGraphAPI).toHaveBeenCalledWith('token', 'POST', 'me/messages/m1/reply', { comment: 'Thanks' });
  });

  test('reply-all with extra CC', async () => {
    await handleReplyEmail({ id: 'm1', body: 'Hi all', replyAll: true, cc: 'a@x.com, b@x.com' });
    const [, , path, payload] = callGraphAPI.mock.calls[0];
    expect(path).toBe('me/messages/m1/replyAll');
    expect(payload.message.ccRecipients).toEqual([
      { emailAddress: { address: 'a@x.com' } },
      { emailAddress: { address: 'b@x.com' } }
    ]);
  });

  test('draftOnly creates a draft instead of sending', async () => {
    callGraphAPI.mockResolvedValue({ id: 'd1', subject: 'RE: x' });
    const res = await handleReplyEmail({ id: 'm1', body: 'Draft', draftOnly: true });
    expect(callGraphAPI.mock.calls[0][2]).toBe('me/messages/m1/createReply');
    expect(res.content[0].text).toMatch(/draft/i);
    expect(res.content[0].text).toMatch(/d1/);
  });

  test('reports auth errors', async () => {
    ensureAuthenticated.mockRejectedValue(new Error('Authentication required'));
    const res = await handleReplyEmail({ id: 'm1', body: 'x' });
    expect(res.content[0].text).toMatch(/authenticate/);
  });
});

describe('forward-email', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ensureAuthenticated.mockResolvedValue('token');
    callGraphAPI.mockResolvedValue({});
  });

  test('requires a recipient', async () => {
    const res = await handleForwardEmail({ id: 'm1' });
    expect(res.content[0].text).toMatch(/recipient/);
    expect(callGraphAPI).not.toHaveBeenCalled();
  });

  test('forwards to recipients', async () => {
    await handleForwardEmail({ id: 'm1', to: 'a@x.com', comment: 'FYI' });
    expect(callGraphAPI).toHaveBeenCalledWith('token', 'POST', 'me/messages/m1/forward', {
      comment: 'FYI',
      toRecipients: [{ emailAddress: { address: 'a@x.com' } }]
    });
  });

  test('draftOnly uses createForward', async () => {
    await handleForwardEmail({ id: 'm1', to: 'a@x.com', draftOnly: true });
    expect(callGraphAPI.mock.calls[0][2]).toBe('me/messages/m1/createForward');
  });
});

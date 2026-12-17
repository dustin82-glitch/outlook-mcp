/**
 * Reply, reply-all and forward functionality
 */
const { callGraphAPI } = require('../utils/graph-api');
const { ensureAuthenticated } = require('../auth');
const { textResponse, errorResponse, toRecipients } = require('../utils/tool-response');

/**
 * Reply (or reply-all) to an email.
 * With draftOnly=true the reply is saved to Drafts instead of being sent.
 */
async function handleReplyEmail(args) {
  const { id, body, replyAll = false, cc, draftOnly = false } = args;

  if (!id) return textResponse("Email ID is required.");
  if (!body) return textResponse("Reply body is required.");

  try {
    const accessToken = await ensureAuthenticated();
    const action = replyAll ? 'replyAll' : 'reply';
    const ccRecipients = toRecipients(cc);

    if (draftOnly) {
      const createAction = replyAll ? 'createReplyAll' : 'createReply';
      const payload = { comment: body };
      if (ccRecipients.length) payload.message = { ccRecipients };
      const draft = await callGraphAPI(accessToken, 'POST', `me/messages/${id}/${createAction}`, payload);
      return textResponse(`Reply saved as a draft (not sent).\nDraft ID: ${draft.id || 'unknown'}\nSubject: ${draft.subject || ''}`);
    }

    const payload = { comment: body };
    if (ccRecipients.length) payload.message = { ccRecipients };
    await callGraphAPI(accessToken, 'POST', `me/messages/${id}/${action}`, payload);
    return textResponse(`${replyAll ? 'Reply-all' : 'Reply'} sent successfully.`);
  } catch (error) {
    return errorResponse('replying to email', error);
  }
}

/**
 * Forward an email to one or more recipients.
 * With draftOnly=true the forward is saved to Drafts instead of being sent.
 */
async function handleForwardEmail(args) {
  const { id, to, comment = '', draftOnly = false } = args;

  if (!id) return textResponse("Email ID is required.");
  const recipients = toRecipients(to);
  if (!recipients.length) return textResponse("At least one recipient (to) is required.");

  try {
    const accessToken = await ensureAuthenticated();

    if (draftOnly) {
      const draft = await callGraphAPI(accessToken, 'POST', `me/messages/${id}/createForward`, {
        comment,
        toRecipients: recipients
      });
      return textResponse(`Forward saved as a draft (not sent).\nDraft ID: ${draft.id || 'unknown'}\nSubject: ${draft.subject || ''}`);
    }

    await callGraphAPI(accessToken, 'POST', `me/messages/${id}/forward`, {
      comment,
      toRecipients: recipients
    });
    return textResponse(`Email forwarded to ${recipients.map(r => r.emailAddress.address).join(', ')}.`);
  } catch (error) {
    return errorResponse('forwarding email', error);
  }
}

module.exports = { handleReplyEmail, handleForwardEmail };

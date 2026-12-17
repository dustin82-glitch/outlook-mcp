/**
 * Attachment listing and reading
 */
const { callGraphAPI } = require('../utils/graph-api');
const { ensureAuthenticated } = require('../auth');
const { textResponse, errorResponse } = require('../utils/tool-response');
const { sanitizeHtmlToText } = require('../utils/html-sanitizer');

const MAX_TEXT_CHARS = 100000;
const TEXT_TYPES = [/^text\//i, /json/i, /xml/i, /csv/i, /calendar/i];
const TEXT_EXTENSIONS = /\.(txt|csv|tsv|md|json|xml|ics|log|html?)$/i;

function formatSize(bytes) {
  if (bytes == null) return 'unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isTextAttachment(att) {
  return TEXT_TYPES.some(re => re.test(att.contentType || '')) || TEXT_EXTENSIONS.test(att.name || '');
}

async function handleListAttachments(args) {
  const { id } = args;
  if (!id) return textResponse("Email ID is required.");

  try {
    const accessToken = await ensureAuthenticated();
    const response = await callGraphAPI(accessToken, 'GET', `me/messages/${id}/attachments`, null, {
      $select: 'id,name,contentType,size,isInline'
    });
    const items = response.value || [];
    if (!items.length) return textResponse("This email has no attachments.");

    const lines = items.map((att, i) =>
      `${i + 1}. ${att.name} (${att.contentType || 'unknown type'}, ${formatSize(att.size)})${att.isInline ? ' [inline]' : ''}\n   Attachment ID: ${att.id}`
    );
    return textResponse(`Found ${items.length} attachment(s):\n\n${lines.join('\n')}`);
  } catch (error) {
    return errorResponse('listing attachments', error);
  }
}

async function handleReadAttachment(args) {
  const { id, attachmentId } = args;
  if (!id || !attachmentId) return textResponse("Both email ID (id) and attachmentId are required.");

  try {
    const accessToken = await ensureAuthenticated();
    const att = await callGraphAPI(accessToken, 'GET', `me/messages/${id}/attachments/${attachmentId}`);
    const header = `Attachment: ${att.name} (${att.contentType || 'unknown type'}, ${formatSize(att.size)})`;

    if (att['@odata.type'] && !att['@odata.type'].includes('fileAttachment')) {
      return textResponse(`${header}\n\nThis is an attached item or link, not a file, so its content can't be read here.`);
    }
    if (!att.contentBytes) {
      return textResponse(`${header}\n\nNo content was returned for this attachment.`);
    }
    if (!isTextAttachment(att)) {
      return textResponse(`${header}\n\nThis file type can't be shown as text. Only text-based attachments (txt, csv, json, xml, html, ics, md) can be read with this tool.`);
    }

    let text = Buffer.from(att.contentBytes, 'base64').toString('utf8');
    if (/html/i.test(att.contentType || '') || /\.html?$/i.test(att.name || '')) {
      text = sanitizeHtmlToText(text);
    }
    let note = '';
    if (text.length > MAX_TEXT_CHARS) {
      text = text.slice(0, MAX_TEXT_CHARS);
      note = `\n\n[Truncated to the first ${MAX_TEXT_CHARS} characters]`;
    }
    return textResponse(`${header}\n\n${text}${note}`);
  } catch (error) {
    return errorResponse('reading attachment', error);
  }
}

module.exports = { handleListAttachments, handleReadAttachment, isTextAttachment };

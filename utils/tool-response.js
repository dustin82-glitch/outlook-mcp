/**
 * Small helpers shared by the newer tool handlers
 */

function textResponse(text) {
  return { content: [{ type: "text", text }] };
}

function errorResponse(action, error) {
  if (error.message === 'Authentication required' || error.message === 'UNAUTHORIZED') {
    return textResponse("Authentication required. Please use the 'authenticate' tool first.");
  }
  return textResponse(`Error ${action}: ${error.message}`);
}

function toRecipients(list) {
  if (!list) return [];
  const items = Array.isArray(list) ? list : String(list).split(',');
  return items
    .map(address => String(address).trim())
    .filter(Boolean)
    .map(address => ({ emailAddress: { address } }));
}

module.exports = { textResponse, errorResponse, toRecipients };

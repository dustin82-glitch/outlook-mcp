#!/usr/bin/env node
/**
 * Outlook desktop MCP server.
 *
 * Talks to the classic Outlook app on this Windows PC through COM, so it works
 * with the account Outlook is already signed in to. No Azure app or Graph
 * consent is needed. Classic Outlook must be installed (the "new Outlook" app
 * has no COM interface).
 */
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { tools } = require('./tools');

const server = new Server(
  { name: 'outlook-desktop', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const { name, arguments: args = {} } = request.params;
  const tool = tools.find(t => t.name === name);
  if (!tool) {
    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  }
  console.error(`outlook-desktop: ${name}`);
  return tool.handler(args);
});

server.connect(new StdioServerTransport())
  .then(() => console.error('outlook-desktop MCP server running'))
  .catch(err => {
    console.error(`outlook-desktop failed to start: ${err.message}`);
    process.exit(1);
  });

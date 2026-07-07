#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createBooneMcpServer } from './server.js';

export async function runMcpServer(): Promise<void> {
  const server = createBooneMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('boone-mcp-server running on stdio\n');
}

const invokedDirectly =
  process.argv[1]?.endsWith('mcp/index.js') || process.argv[1]?.endsWith('boone-mcp');

if (invokedDirectly) {
  runMcpServer().catch((err) => {
    process.stderr.write(`boone-mcp-server failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}

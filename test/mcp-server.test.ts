import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, cp, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

let home: string;
let client: Client;
const originalHome = process.env.HOME;

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'boone-mcp-'));
  process.env.HOME = home;

  const packsDir = join(home, '.boone', 'packs');
  await mkdir(packsDir, { recursive: true });
  await cp(join(process.cwd(), 'packs/javascript-okf'), join(packsDir, 'javascript-okf'), { recursive: true });
  await cp(join(process.cwd(), 'packs/react-okf'), join(packsDir, 'react-okf'), { recursive: true });

  const { createBooneMcpServer } = await import('../src/mcp/server.js');
  const server = createBooneMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterAll(async () => {
  process.env.HOME = originalHome;
  await rm(home, { recursive: true, force: true });
});

describe('boone MCP server', () => {
  it('exposes the expected tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'boone_add_concept',
      'boone_get_concept',
      'boone_learning_path',
      'boone_list_packs',
      'boone_search',
    ]);
  });

  it('lists installed packs', async () => {
    const result = (await client.callTool({ name: 'boone_list_packs', arguments: {} })) as {
      structuredContent: { packs: Array<{ id: string; conceptCount: number }> };
    };
    const ids = result.structuredContent.packs.map((p) => p.id).sort();
    expect(ids).toEqual(['javascript-okf', 'react-okf']);
  });

  it('searches and fetches a concept', async () => {
    const search = (await client.callTool({
      name: 'boone_search',
      arguments: { query: 'closure' },
    })) as { structuredContent: { results: Array<{ id: string }> } };
    expect(search.structuredContent.results[0].id).toBe('javascript-okf:concepts/closures');

    const get = (await client.callTool({
      name: 'boone_get_concept',
      arguments: { ref: 'closures' },
    })) as { structuredContent: { concept: { conceptId: string; type: string; content: string } } };
    expect(get.structuredContent.concept.conceptId).toBe('concepts/closures');
    expect(get.structuredContent.concept.type).toBe('Concept');
    expect(get.structuredContent.concept.content).toContain('closure');
  });

  it('finds a cross-pack learning path', async () => {
    const result = (await client.callTool({
      name: 'boone_learning_path',
      arguments: { concepts: ['scope', 'hooks'] },
    })) as { structuredContent: { path: Array<{ title: string }> } };
    expect(result.structuredContent.path.map((p) => p.title)).toEqual(['Scope', 'Closures', 'Hooks']);
  });

  it('adds a concept and blocks duplicates', async () => {
    const add = (await client.callTool({
      name: 'boone_add_concept',
      arguments: {
        pack: 'javascript-okf',
        title: 'Async Await',
        description: 'Syntax sugar over promises',
        prerequisites: ['functions'],
        body: '# Async Await\n\nBuilt on [functions](/concepts/functions.md).',
      },
    })) as { structuredContent: { id: string } };
    expect(add.structuredContent.id).toBe('javascript-okf:concepts/async-await');

    const dup = (await client.callTool({
      name: 'boone_add_concept',
      arguments: { pack: 'javascript-okf', title: 'Async Await', body: '# dup' },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(dup.isError).toBe(true);
    expect(dup.content[0].text).toContain('already exists');
  });

  it('returns actionable errors for unknown refs', async () => {
    const result = (await client.callTool({
      name: 'boone_search',
      arguments: { query: 'closure', pack: 'nonexistent-okf' },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('Installed packs');
  });
});

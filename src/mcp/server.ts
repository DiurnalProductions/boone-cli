import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ConceptNode, GraphIndex } from '../core/types.js';
import { loadPacks, matchConcepts, slugify } from '../okf/loader.js';
import { getGraphIndex, buildGraphIndex, resolveConceptRef, getNeighbors, getPrerequisiteChain } from '../okf/graph.js';
import { resolveConcept } from '../okf/resolve.js';
import { findMultiPath } from '../graph/traversal.js';
import { addConceptToPack, type ConceptDraft } from '../okf/author.js';

const CHARACTER_LIMIT = 25000;

let writeQueue: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => undefined);
  return next;
}

function summarize(node: ConceptNode) {
  return {
    id: node.id,
    conceptId: node.conceptId,
    pack: node.packId,
    type: node.type,
    title: node.title,
    ...(node.description ? { description: node.description } : {}),
    tags: node.tags,
  };
}

function noPacksError() {
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: 'Error: No OKF knowledge packs are installed. Install packs first with `boone install` (or `boone setup`) in a terminal, then retry.',
      },
    ],
  };
}

function ok(output: unknown) {
  let text = JSON.stringify(output, null, 2);
  if (text.length > CHARACTER_LIMIT) {
    text =
      text.slice(0, CHARACTER_LIMIT) +
      '\n… (truncated — narrow the query with `pack` or a lower `limit`)';
  }
  return {
    content: [{ type: 'text' as const, text }],
    structuredContent: output as Record<string, unknown>,
  };
}

function fail(message: string) {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

async function requireIndex(): Promise<GraphIndex | null> {
  const index = await getGraphIndex();
  return Object.keys(index.nodes).length > 0 ? index : null;
}

function resolveAuthorRef(index: GraphIndex, ref: string, packId: string): string {
  const trimmed = ref.trim();
  if (trimmed.includes(':') || trimmed.includes('/')) return trimmed;
  const hit = resolveConcept(index, trimmed);
  if (hit.node && hit.node.packId === packId) return hit.node.conceptId;
  if (hit.node) return hit.node.id;
  return `concepts/${slugify(trimmed)}`;
}

export function createBooneMcpServer(): McpServer {
  const server = new McpServer({
    name: 'boone-mcp-server',
    version: '0.1.0',
  });

  server.registerTool(
    'boone_list_packs',
    {
      title: 'List installed knowledge packs',
      description: `List the OKF knowledge packs installed in the local Boone knowledge base (~/.boone/packs).

Returns: { packs: [{ id, name, version, okfVersion, description, conceptCount }] }

Use this first to discover what knowledge domains are available before searching.`,
      inputSchema: {},
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      const packs = await loadPacks();
      if (packs.length === 0) return noPacksError();
      return ok({
        packs: packs.map((p) => ({
          id: p.id,
          name: p.name,
          version: p.version ?? null,
          okfVersion: p.okfVersion ?? null,
          description: p.description ?? null,
          conceptCount: p.conceptCount,
        })),
      });
    },
  );

  server.registerTool(
    'boone_search',
    {
      title: 'Search concepts',
      description: `Search concepts across installed OKF knowledge packs by term, question, or API identifier (e.g. "useState").

Args:
  - query (string): Search term or natural-language question
  - pack (string, optional): Restrict to one pack id (e.g. "typescript-okf")
  - limit (number, optional): Max results, 1-50 (default 10)

Returns: { total, results: [{ id, conceptId, pack, type, title, description, tags, snippet }] }

Follow up with boone_get_concept using a result's "id" to read the full content.`,
      inputSchema: {
        query: z.string().min(1).max(300).describe('Search term or question'),
        pack: z.string().optional().describe('Restrict to one pack id, e.g. "typescript-okf"'),
        limit: z.number().int().min(1).max(50).default(10).describe('Max results (default 10)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ query, pack, limit }) => {
      const index = await requireIndex();
      if (!index) return noPacksError();

      let pool = Object.values(index.nodes);
      if (pack) {
        pool = pool.filter((n) => n.packId === pack || n.packId.includes(pack));
        if (pool.length === 0) {
          const installed = [...new Set(Object.values(index.nodes).map((n) => n.packId))];
          return fail(`Pack not found: ${pack}. Installed packs: ${installed.join(', ')}`);
        }
      }

      const matches = matchConcepts(pool, query);
      const results = matches.slice(0, limit).map((node) => ({
        ...summarize(node),
        snippet: node.content.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.trim().slice(0, 200) ?? '',
      }));

      if (results.length === 0) {
        return ok({ total: 0, results: [], hint: `No matches for "${query}". Try a broader term or boone_list_packs to see available domains.` });
      }
      return ok({ total: matches.length, results });
    },
  );

  server.registerTool(
    'boone_get_concept',
    {
      title: 'Get a concept',
      description: `Fetch one concept's full markdown content plus its graph neighborhood.

Args:
  - ref (string): Concept reference — full id ("typescript-okf:concepts/generics"), concept path ("concepts/generics"), basename ("generics"), or title ("Generics"). Fuzzy-resolved.

Returns: { concept: { id, conceptId, pack, type, title, description, tags, resource, timestamp, content, prerequisites, related, links }, prerequisiteChain: [...], neighbors: { prerequisites, related, crossPack } }

If the ref is ambiguous, returns nearHits to choose from.`,
      inputSchema: {
        ref: z.string().min(1).max(300).describe('Concept id, path, basename, or title'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ ref }) => {
      const index = await requireIndex();
      if (!index) return noPacksError();

      const resolved = resolveConceptRef(index, ref);
      if (!resolved.node) {
        if (resolved.nearHits.length > 0) {
          return ok({
            concept: null,
            nearHits: resolved.nearHits.map(summarize),
            hint: `No exact match for "${ref}". Call again with one of the nearHits ids.`,
          });
        }
        return fail(`Concept not found: "${ref}". Use boone_search to find valid concept ids.`);
      }

      const node = resolved.node;
      const neighbors = getNeighbors(index, node.id);
      const chain = getPrerequisiteChain(index, node.id);

      return ok({
        concept: {
          ...summarize(node),
          resource: node.resource ?? null,
          timestamp: node.timestamp ?? null,
          content: node.content,
          prerequisites: node.prerequisites,
          related: node.related,
          links: node.links,
        },
        resolvedFuzzily: resolved.autoResolved,
        prerequisiteChain: chain.map(summarize),
        neighbors: {
          prerequisites: neighbors.prerequisites.map(summarize),
          related: neighbors.related.map(summarize),
          crossPack: neighbors.crossPack.map(summarize),
        },
      });
    },
  );

  server.registerTool(
    'boone_learning_path',
    {
      title: 'Find a learning path',
      description: `Find a path through the knowledge graph connecting two or more concepts, across packs. Useful for building a learning progression ("how do I get from closures to React hooks?").

Args:
  - concepts (string[]): 2+ concept refs in order (fuzzy-resolved like boone_get_concept)

Returns: { path: [{ id, title, pack }] } or an error if no route exists (packs may not be bridged yet — the human can run \`boone bridge\`).`,
      inputSchema: {
        concepts: z.array(z.string().min(1)).min(2).max(6).describe('Ordered concept refs, e.g. ["closures", "hooks"]'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ concepts }) => {
      const index = await requireIndex();
      if (!index) return noPacksError();

      const path = findMultiPath(index, concepts);
      if (!path) {
        return fail(
          `No path found between: ${concepts.join(' → ')}. The concepts may be unconnected, or their packs not bridged. Verify refs with boone_search; a human can run \`boone bridge\` to infer cross-pack links.`,
        );
      }

      return ok({
        path: path.map((id) => {
          const node = index.nodes[id];
          return node ? { id, title: node.title, pack: node.packId } : { id, title: id, pack: null };
        }),
      });
    },
  );

  server.registerTool(
    'boone_add_concept',
    {
      title: 'Add a concept to a pack',
      description: `Author a new concept into an installed knowledge pack. Writes an OKF v0.1-conformant markdown file, updates the directory index.md, appends a log.md entry, and recompiles the graph index.

Args:
  - pack (string): Installed pack id (see boone_list_packs)
  - title (string): Concept title
  - body (string): Markdown body. Link related concepts with bundle-relative links like [functions](/concepts/functions.md)
  - path (string, optional): Concept path within the bundle (default: concepts/<slugified-title>)
  - type (string, optional): OKF concept type (default "Concept")
  - description (string, optional): One-line summary
  - tags (string[], optional)
  - prerequisites (string[], optional): Concept refs, fuzzy-resolved
  - related (string[], optional): Concept refs, fuzzy-resolved
  - resource (string, optional): Canonical URI
  - overwrite (boolean, optional): Allow replacing an existing concept (default false)

Returns: { conceptId, id, filePath, graphNodes }

Does NOT overwrite existing concepts unless overwrite=true.`,
      inputSchema: {
        pack: z.string().min(1).describe('Installed pack id'),
        title: z.string().min(1).max(200).describe('Concept title'),
        body: z.string().min(1).describe('Markdown body'),
        path: z.string().optional().describe('Concept path, e.g. concepts/event_loop'),
        type: z.string().optional().describe('OKF type (default "Concept")'),
        description: z.string().optional().describe('One-line summary'),
        tags: z.array(z.string()).optional(),
        prerequisites: z.array(z.string()).optional().describe('Prerequisite concept refs'),
        related: z.array(z.string()).optional().describe('Related concept refs'),
        resource: z.string().optional().describe('Canonical resource URI'),
        overwrite: z.boolean().default(false).describe('Replace an existing concept file'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (params) =>
      enqueueWrite(async () => {
        const packs = await loadPacks();
        if (packs.length === 0) return noPacksError();

        const target = packs.find((p) => p.id === params.pack) ?? packs.find((p) => p.id.includes(params.pack));
        if (!target) {
          return fail(`Pack not found: ${params.pack}. Installed: ${packs.map((p) => p.id).join(', ')}`);
        }

        const index = await getGraphIndex();
        const conceptPath = (params.path ?? `concepts/${slugify(params.title)}`).replace(/^\//, '').replace(/\.md$/, '');
        const existingId = `${target.id}:${conceptPath}`;
        const targetFile = join(target.path, `${conceptPath}.md`);
        if ((index.nodes[existingId] || existsSync(targetFile)) && !params.overwrite) {
          return fail(`Concept already exists: ${existingId}. Pass overwrite=true to replace it, or choose a different path.`);
        }

        const draft: ConceptDraft = {
          conceptPath,
          type: params.type?.trim() || 'Concept',
          title: params.title.trim(),
          description: params.description?.trim() || undefined,
          resource: params.resource?.trim() || undefined,
          tags: params.tags ?? [],
          prerequisites: (params.prerequisites ?? []).map((r) => resolveAuthorRef(index, r, target.id)),
          related: (params.related ?? []).map((r) => resolveAuthorRef(index, r, target.id)),
          body: params.body,
        };

        const { filePath, relFile } = await addConceptToPack(target.path, draft);
        const rebuilt = await buildGraphIndex(true);

        return ok({
          conceptId: relFile.replace(/\.md$/, ''),
          id: `${target.id}:${relFile.replace(/\.md$/, '')}`,
          filePath,
          graphNodes: Object.keys(rebuilt.nodes).length,
        });
      }),
  );

  return server;
}

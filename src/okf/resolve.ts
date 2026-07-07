import type { ConceptNode, GraphIndex } from '../core/types.js';

export interface ScoredConcept {
  node: ConceptNode;
  score: number;
}

export interface ResolveResult {
  node: ConceptNode | null;
  nearHits: ConceptNode[];
  autoResolved: boolean;
  query: string;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0),
  );

  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }

  return matrix[a.length][b.length];
}

function stemAffinity(query: string, candidate: string): number {
  const q = query.toLowerCase();
  const c = candidate.toLowerCase();
  if (q === c) return 100;
  if (c.startsWith(q) || q.startsWith(c)) return 85;
  if (c === `${q}s` || q === `${c}s`) return 90;
  if (c === `${q}es` || q === `${c}es`) return 88;
  if (c === `${q}ing` || q === c.replace(/ing$/, '')) return 75;
  if (c === `${q}ed` || q === c.replace(/ed$/, '')) return 70;
  return 0;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Strip sentence punctuation; preserve dots inside identifiers (e.g. html.inputs). */
export function normalizeRef(ref: string): string {
  return ref
    .toLowerCase()
    .replace(/[?!,'"]/g, '')
    .replace(/\.$/, '')
    .trim();
}

export function isApiIdentifier(ref: string): boolean {
  return /^[a-z][a-zA-Z0-9]*$/.test(ref) && /[A-Z]/.test(ref);
}

function scoreContentMatch(ref: string, content: string): number {
  let score = 0;

  if (isApiIdentifier(ref) && content.includes(ref)) {
    score += 150;
    const count = content.split(ref).length - 1;
    score += Math.min(count * 8, 32);
  }

  const q = ref.toLowerCase();
  const lower = content.toLowerCase();
  if (lower.includes(q)) {
    score += 20;
    const count = (lower.match(new RegExp(escapeRegex(q), 'g')) || []).length;
    score += Math.min(count * 4, 16);
  }

  return score;
}

export function extractContentSnippet(content: string, ref: string, radius = 280): string | null {
  const needles = isApiIdentifier(ref) ? [ref, ref.toLowerCase()] : [ref.toLowerCase()];
  const lower = content.toLowerCase();

  for (const needle of needles) {
    const idx = needle === ref ? content.indexOf(ref) : lower.indexOf(needle);
    if (idx === -1) continue;

    const start = Math.max(0, idx - radius);
    const end = Math.min(content.length, idx + needle.length + radius);
    let snippet = content.slice(start, end).trim();
    if (start > 0) snippet = '…' + snippet;
    if (end < content.length) snippet = snippet + '…';
    return snippet;
  }

  return null;
}

export function scoreConceptRef(ref: string, node: ConceptNode): number {
  const q = normalizeRef(ref);
  if (!q) return 0;

  const title = node.title.toLowerCase();
  const id = node.id.toLowerCase();
  const fullConceptId = node.conceptId.toLowerCase();
  const conceptId = fullConceptId.split('/').pop() ?? fullConceptId;
  const tags = node.tags.map((t) => t.toLowerCase());

  let score = 0;

  if (id === q || fullConceptId === q || conceptId === q) score += 200;
  if (title === q) score += 200;

  score += stemAffinity(q, title);
  score += stemAffinity(q, conceptId);

  if (title.includes(q) || conceptId.includes(q)) score += 40;
  if (q.includes(title) && title.length > 2) score += 25;
  if (tags.some((t) => t === q || t.includes(q) || q.includes(t))) score += 30;

  score += scoreContentMatch(ref.trim(), node.content);

  if (isApiIdentifier(ref.trim()) && node.packId.includes('react')) {
    score += 25;
  }

  const titleDist = levenshtein(q, title);
  const idDist = levenshtein(q, conceptId);
  const bestDist = Math.min(titleDist, idDist);
  if (bestDist <= 3) {
    score += Math.max(0, 65 - bestDist * 18);
  }

  return score;
}

export function rankConcepts(nodes: ConceptNode[], ref: string): ScoredConcept[] {
  return nodes
    .map((node) => ({ node, score: scoreConceptRef(ref, node) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);
}

export function resolveConcept(
  index: GraphIndex,
  ref: string,
  options: { minScore?: number; autoResolve?: boolean } = {},
): ResolveResult {
  if (index.nodes[ref]) {
    return { node: index.nodes[ref], nearHits: [], autoResolved: false, query: ref };
  }

  const lowerRef = ref.toLowerCase();
  const direct = Object.values(index.nodes).find((n) => n.id.toLowerCase() === lowerRef);
  if (direct) {
    return { node: direct, nearHits: [], autoResolved: false, query: ref };
  }

  const minScore = options.minScore ?? 35;
  const autoResolve = options.autoResolve !== false;
  const ranked = rankConcepts(Object.values(index.nodes), ref);

  if (ranked.length === 0) {
    return { node: null, nearHits: [], autoResolved: false, query: ref };
  }

  const nearHits = ranked.filter((r) => r.score >= minScore).slice(0, 5).map((r) => r.node);
  const best = ranked[0];
  const second = ranked[1];
  const q = normalizeRef(ref);
  const fullConceptId = best.node.conceptId.toLowerCase();
  const conceptBase = fullConceptId.split('/').pop() ?? fullConceptId;
  const exactMatch =
    best.node.title.toLowerCase() === q ||
    fullConceptId === q ||
    conceptBase === q ||
    best.node.id.toLowerCase() === q;

  const clearWinner =
    best.score >= 150 ||
    (best.score >= 70 && (!second || best.score - second.score >= 25));

  if (autoResolve && clearWinner) {
    return {
      node: best.node,
      nearHits,
      autoResolved: !exactMatch,
      query: ref,
    };
  }

  if (best.score >= 200 && exactMatch) {
    return { node: best.node, nearHits, autoResolved: false, query: ref };
  }

  return { node: null, nearHits, autoResolved: false, query: ref };
}

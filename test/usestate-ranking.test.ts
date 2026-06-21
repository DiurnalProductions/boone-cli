import { describe, it, expect } from 'vitest';
import { scoreConceptRef } from '../src/okf/resolve.js';
import type { ConceptNode } from '../src/core/types.js';

const hooks: ConceptNode = {
  id: 'react-okf:hooks',
  title: 'Hooks',
  pack: 'react-okf',
  packId: 'react-okf',
  filePath: '',
  content: 'Hooks use `useState` and `useEffect`. const [x, setX] = useState(0);',
  prerequisites: [],
  related: [],
  crossPack: [],
  tags: ['react', 'state'],
};

const closures: ConceptNode = {
  id: 'javascript-okf:closures',
  title: 'Closures',
  pack: 'javascript-okf',
  packId: 'javascript-okf',
  filePath: '',
  content: 'Closures are fundamental to React hooks like `useState`.',
  prerequisites: [],
  related: [],
  crossPack: [],
  tags: ['js'],
};

describe('API identifier search ranking', () => {
  it('ranks react hooks above closures for useState', () => {
    const hooksScore = scoreConceptRef('useState', hooks);
    const closuresScore = scoreConceptRef('useState', closures);
    expect(hooksScore).toBeGreaterThan(closuresScore);
  });
});

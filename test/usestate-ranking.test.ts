import { describe, it, expect } from 'vitest';
import { scoreConceptRef } from '../src/okf/resolve.js';
import { makeNode } from './helpers.js';

const hooks = makeNode({
  id: 'react-okf:concepts/hooks',
  title: 'Hooks',
  content: 'Hooks use `useState` and `useEffect`. const [x, setX] = useState(0);',
  tags: ['react', 'state'],
});

const closures = makeNode({
  id: 'javascript-okf:concepts/closures',
  title: 'Closures',
  content: 'Closures are fundamental to React hooks like `useState`.',
  tags: ['js'],
});

describe('API identifier search ranking', () => {
  it('ranks react hooks above closures for useState', () => {
    const hooksScore = scoreConceptRef('useState', hooks);
    const closuresScore = scoreConceptRef('useState', closures);
    expect(hooksScore).toBeGreaterThan(closuresScore);
  });
});

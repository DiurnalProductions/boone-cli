---
type: Concept
title: Hooks
description: Functions that let functional components use state and lifecycle features.
tags: [react, state]
timestamp: 2026-07-06T00:00:00Z
prerequisites:
  - concepts/react
  - javascript-okf:concepts/closures
related:
  - concepts/react
---

# Hooks

Hooks let functional components use state and lifecycle features. `useState` and `useEffect` rely on closures to preserve state between renders. See [React](/concepts/react.md) for the component model.

```js
function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
```

Understanding closures in JavaScript is a prerequisite for mastering React hooks.

---
id: hooks
title: Hooks
pack: react-okf
prerequisites:
  - react
  - javascript-okf/closures
related:
  - react
tags:
  - react
  - state
cross_pack:
  - javascript-okf/closures
---

# Hooks

Hooks let functional components use state and lifecycle features. `useState` and `useEffect` rely on closures to preserve state between renders.

```js
function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{count}</button>;
}
```

Understanding closures in JavaScript is a prerequisite for mastering React hooks.

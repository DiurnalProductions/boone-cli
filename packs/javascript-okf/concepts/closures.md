---
type: Concept
title: Closures
description: Functions that retain access to their lexical scope after the outer function returns.
tags: [js, advanced]
timestamp: 2026-07-06T00:00:00Z
prerequisites:
  - concepts/functions
  - concepts/scope
related:
  - react-okf:concepts/hooks
---

# Closures

A **closure** is a function that retains access to variables from its lexical scope even after the outer function has returned. Closures build directly on [functions](/concepts/functions.md) and [scope](/concepts/scope.md).

```js
function makeCounter() {
  let count = 0;
  return function () {
    return ++count;
  };
}
```

Closures enable data privacy, partial application, and are fundamental to React hooks like `useState` and `useEffect`.

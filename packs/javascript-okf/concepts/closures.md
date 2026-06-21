---
id: closures
title: Closures
pack: javascript-okf
prerequisites:
  - functions
  - scope
related:
  - hooks
tags:
  - js
  - advanced
cross_pack:
  - react-okf/hooks
---

# Closures

A **closure** is a function that retains access to variables from its lexical scope even after the outer function has returned.

```js
function makeCounter() {
  let count = 0;
  return function () {
    return ++count;
  };
}
```

Closures enable data privacy, partial application, and are fundamental to React hooks like `useState` and `useEffect`.

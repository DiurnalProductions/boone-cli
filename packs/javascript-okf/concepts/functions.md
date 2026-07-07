---
type: Concept
title: Functions
description: Reusable, first-class blocks of code and the foundation for closures and callbacks.
tags: [js, fundamentals]
timestamp: 2026-07-06T00:00:00Z
related:
  - concepts/closures
  - concepts/scope
---

# Functions

Functions are reusable blocks of code that perform a specific task. In JavaScript, functions are first-class citizens — they can be assigned to variables, passed as arguments, and returned from other functions.

```js
function greet(name) {
  return `Hello, ${name}`;
}
```

Functions form the foundation for [closures](/concepts/closures.md), callbacks, and higher-order patterns used throughout JavaScript and React. Name resolution inside a function follows [scope](/concepts/scope.md) rules.

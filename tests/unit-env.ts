// The unit tests' environment: Node, but the code compiled as it is for the browser. Svelte's
// server build behaves differently in ways the note depends on ($state.snapshot copies nothing
// there, so a block's items would be the very objects it was given, unlike in the app).
import type { Environment } from 'vitest/environments';

export default {
  name: 'browser-build',
  viteEnvironment: 'client',
  setup: () => ({ teardown() {} }),
} satisfies Environment;

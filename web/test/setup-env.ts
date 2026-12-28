// Runs before each web test file: the shared Chromium and scratch folder of test/global-setup.ts.
// Child processes (ops/check_layout.js, ops/a11y.js, astro) inherit process.env.
import { inject } from "vitest";

process.env.HTB_TEST_BROWSER_WS = inject("browserWs");
process.env.HTB_TEST_RUN = inject("runDir");

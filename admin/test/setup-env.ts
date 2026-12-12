// Runs before each test file: src/pb.ts reads PB_URL outside the browser.
import { afterAll, inject } from "vitest";
import { cleanup, configure } from "@testing-library/preact";
import { act } from "preact/test-utils";
import { prefDefault } from "../src/writing/prefs";

// the "mem" project (vite.config.ts) starts no PocketBase: a closed port, so a stray request fails at once
process.env.PB_URL = inject("pbUrl") ?? "http://127.0.0.1:9";

// The post body is the Plain editor (a textarea) unless a test picks Rich (setPref("rich")):
// the older tests type into the textarea. test/writing.test.tsx covers both editors.
prefDefault.pref = "plain";

// waitFor / findBy* wait up to 5 s (the default 1 s flaked under load: a save round trip to the
// test PocketBase plus a re-render can take longer when the three suites run at once).
configure({ asyncUtilTimeout: 5000 });

// Before the test file's page goes away: run the effects Preact still holds, unmount, and wait
// out Preact's after-paint timer (35 ms, preact/hooks RAF_TIMEOUT). A late effect cleanup after
// the page was gone threw "removeEventListener is not defined" now and then (plan B3).
afterAll(async () => {
  await act(async () => {});
  cleanup();
  await new Promise((r) => setTimeout(r, 60));
});

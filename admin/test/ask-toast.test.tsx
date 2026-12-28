/** Metro round 3: the page's own question dialog, messages without a timer, "Try again" after a failed save. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { askDelete } from "../src/ui/ask";
import { SaveState } from "../src/ui/autosave";
import { dropUndo, SEEN_MS, Toast, toast } from "../src/ui/Toast";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("ask", () => {
  test("Cancel has the focus and comes first; Escape is Cancel; the focus goes back", async () => {
    render(<button type="button">Start</button>);
    screen.getByText("Start").focus();
    const answer = askDelete("post");
    const box = await screen.findByRole("dialog", { name: "Delete this post?" });
    const [first, last] = [...box.querySelectorAll("button")];
    expect([first.textContent, last.textContent]).toEqual(["Cancel", "Delete"]);
    await waitFor(() => expect(document.activeElement).toBe(first));
    fireEvent.keyDown(first, { key: "Escape" });
    fireEvent(box, new Event("cancel", { cancelable: true }));
    expect(await answer).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByText("Start"));
  });
  test("the named action answers yes", async () => {
    const answer = askDelete();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await answer).toBe(true);
  });
});

describe("toast", () => {
  test("an error stays until it is closed", async () => {
    vi.useFakeTimers();
    render(<Toast />);
    toast("Could not save: offline", "error");
    await vi.advanceTimersByTimeAsync(60_000);
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole("alert").textContent).toContain("Could not save: offline");
    fireEvent.click(screen.getByRole("button", { name: "Close message" }));
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.queryByRole("alert")).toBeNull();
  });
  test("a plain message goes at the next press, not before it could be read", async () => {
    vi.useFakeTimers();
    render(<Toast />);
    toast("Uploaded.");
    await vi.advanceTimersByTimeAsync(100);
    fireEvent.pointerDown(document.body);
    await vi.advanceTimersByTimeAsync(SEEN_MS);
    expect(screen.getByText("Uploaded.")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    await vi.advanceTimersByTimeAsync(10);
    expect(screen.queryByText("Uploaded.")).toBeNull();
  });
  test("a later write takes a stale Undo away, never an error", async () => {
    render(<Toast />);
    toast("Moved.", "ok", { label: "Undo", run: () => {} });
    await screen.findByText("Moved.");
    dropUndo();
    await waitFor(() => expect(screen.queryByText("Moved.")).toBeNull());
    toast("Could not save the order: x", "error", { label: "Try again", run: () => {} });
    await screen.findByText(/order/);
    dropUndo();
    expect(screen.getByText(/order/)).toBeTruthy();
  });
});

test("a failed save offers Try again", async () => {
  const again = vi.fn();
  render(<SaveState state="error" at={0} error="offline" onRetry={again} />);
  await userEvent.click(screen.getByRole("button", { name: "Try the save again" }));
  expect(again).toHaveBeenCalledOnce();
});

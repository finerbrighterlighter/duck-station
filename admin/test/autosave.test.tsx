// @pb
import { afterEach, describe, expect, test, vi } from "vitest";
import { asker } from "../src/ui/ask";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { useEffect, useState } from "preact/hooks";
import { useAutosave } from "../src/ui/autosave";
import { Toast } from "../src/ui/Toast";
import { confirmLeave } from "../src/ui/safety";

function Editor({ save, ready = true }: { save: (v: string) => Promise<boolean>; ready?: boolean }) {
  const [v, setV] = useState("a");
  const auto = useAutosave({ value: v, ready, save, onUndo: setV, delay: 50 });
  useEffect(() => auto.reset("a"), []);
  return (
    <div>
      <label>Text <input value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} /></label>
      {auto.indicator}
      <Toast />
    </div>
  );
}

const wait = (ms: number) => act(() => new Promise((ok) => setTimeout(ok, ms)));

afterEach(() => cleanup());

describe("useAutosave (Q3)", () => {
  test("typing saves once after the pause, then Saved + Undo", async () => {
    const save = vi.fn(async () => true);
    render(<Editor save={save} />);
    const box = screen.getByLabelText("Text");
    fireEvent.input(box, { target: { value: "ab" } });
    fireEvent.input(box, { target: { value: "abc" } });
    expect(save).not.toHaveBeenCalled();
    await wait(120);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("abc");
    expect(screen.getByText(/^Saved \d\d:\d\d$/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo the last save" }));
    expect((box as HTMLInputElement).value).toBe("a");
    await wait(120);
    expect(save).toHaveBeenLastCalledWith("a");
  });
  test("not ready holds the save", async () => {
    const save = vi.fn(async () => true);
    render(<Editor save={save} ready={false} />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "x" } });
    await wait(120);
    expect(save).not.toHaveBeenCalled();
  });
  test("a failed save says so", async () => {
    const save = vi.fn(async () => { throw new Error("offline"); });
    render(<Editor save={save} />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "x" } });
    await wait(120);
    expect(screen.getByText("Could not save: offline")).toBeTruthy();
  });
  test("leaving the screen saves what waits and does not ask", async () => {
    const save = vi.fn(async () => true);
    const ask = vi.spyOn(asker, "ask");
    render(<Editor save={save} />);
    fireEvent.input(screen.getByLabelText("Text"), { target: { value: "y" } });
    expect(confirmLeave()).toBe(true);
    await wait(10);
    expect(save).toHaveBeenCalledWith("y");
    expect(ask).not.toHaveBeenCalled();
  });
});

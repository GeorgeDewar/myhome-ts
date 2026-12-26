// @vitest-environment jsdom
import { act, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { NumberKeypad } from "./NumberKeypad";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("types over what is selected and at the cursor, and deletes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const Harness = () => {
    const field = useRef<HTMLInputElement>(null);
    const [value, setValue] = useState("4836");
    return (
      <>
        <input ref={field} value={value} onChange={(event) => setValue(event.target.value)} />
        <output>{value}</output>
        <NumberKeypad field={field} decimal={false} />
      </>
    );
  };
  await act(() => root.render(<Harness />));
  const input = host.querySelector("input")!;
  const press = async (...names: string[]) => {
    for (const name of names) {
      const button = [...host.querySelectorAll("button")].find(
        (item) => (item.getAttribute("aria-label") ?? item.textContent) === name,
      )!;
      await act(() => button.click());
    }
    return host.querySelector("output")!.textContent;
  };
  input.select();
  expect(await press("4", "8", "1")).toBe("481");
  input.setSelectionRange(2, 2);
  expect(await press("6", "0")).toBe("48601");
  expect(await press("Backspace")).toBe("4861");
  expect(await press(".")).toBe("4861");
  input.select();
  expect(await press("Backspace", "Backspace")).toBe("");
  await act(() => root.unmount());
});

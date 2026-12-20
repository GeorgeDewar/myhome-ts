import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadFile } from "./downloadFile";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("downloadFile", () => {
  it("downloads the file and releases the temporary URL", async () => {
    vi.useFakeTimers();
    const link = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
    const appendChild = vi.fn();
    vi.stubGlobal("document", { createElement: vi.fn(() => link), body: { appendChild } });
    vi.stubGlobal("window", { setTimeout });
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:plan");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const bytes = new Uint8Array([1, 2, 3]);

    downloadFile(bytes, "Home.myhome");

    const blob = createUrl.mock.calls[0][0] as Blob;
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(link.href).toBe("blob:plan");
    expect(link.download).toBe("Home.myhome");
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(link.click).toHaveBeenCalledOnce();
    expect(link.remove).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(revokeUrl).toHaveBeenCalledWith("blob:plan");
  });

  it("cleans up and reports an error if starting the download fails", () => {
    vi.useFakeTimers();
    const link = {
      href: "",
      download: "",
      click: vi.fn(() => {
        throw new Error("download failed");
      }),
      remove: vi.fn(),
    };
    vi.stubGlobal("document", { createElement: vi.fn(() => link), body: { appendChild: vi.fn() } });
    vi.stubGlobal("window", { setTimeout });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:plan");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    expect(() => downloadFile(new Uint8Array(), "Home.myhome")).toThrow("download failed");
    expect(link.remove).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(revokeUrl).toHaveBeenCalledWith("blob:plan");
  });
});

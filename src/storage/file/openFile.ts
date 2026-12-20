import { PLAN_FILE_EXTENSION } from "./planFile";

/** Asks for a plan file to read, in any browser; undefined if the user changes their mind. Call from a click. */
export const chooseFileToRead = () =>
  new Promise<File | undefined>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    // Phones don't know the extension, and would leave the files greyed out
    if (!/iPhone|iPad|Android/.test(navigator.userAgent)) input.accept = PLAN_FILE_EXTENSION;
    input.hidden = true;
    const done = (file?: File) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener("change", () => done(input.files?.[0]));
    input.addEventListener("cancel", () => done());
    document.body.appendChild(input);
    input.click();
  });

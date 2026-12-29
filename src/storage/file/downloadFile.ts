import { PLAN_FILE_TYPE } from "./planFile";

/** Downloads a file, a plan file unless `type` says otherwise, under a name without its path. */
export function downloadFile(bytes: Uint8Array<ArrayBuffer>, name: string, type = PLAN_FILE_TYPE) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Let the browser consume the URL before releasing it.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

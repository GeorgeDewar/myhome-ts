/**
 * Keeps CSS variables on the document for the part of the screen that the on-screen keyboard leaves visible, so that
 * dialogs can fit in it: `--visual-top` and `--visual-bottom` (insets) and `--visual-height`. The `keyboard-open` class
 * is for leaving out what there is no room for. Returns a function to stop.
 */
export const trackVisualViewport = () => {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  const { style, classList } = document.documentElement;
  const names = ["--visual-top", "--visual-bottom", "--visual-height"];
  const update = () => {
    // When the page is zoomed, the visible part isn't a useful size for a dialog
    const zoomed = Math.abs(viewport.scale - 1) > 0.01;
    const top = zoomed ? 0 : viewport.offsetTop;
    const height = zoomed ? window.innerHeight : viewport.height;
    const values = [top, Math.max(0, window.innerHeight - height - top), height];
    // Browsers' own bars that come and go are much shorter than a keyboard
    classList.toggle("keyboard-open", window.innerHeight - height > 150);
    names.forEach((name, index) => style.setProperty(name, `${values[index]}px`));
  };
  update();
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  return () => {
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    classList.remove("keyboard-open");
    names.forEach((name) => style.removeProperty(name));
  };
};

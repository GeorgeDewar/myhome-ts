import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A window's diagrams on a phone, which stay at the top while its settings scroll. There is room for one at a time, so
 * when the highlighted part is only in the other one, that is shown instead.
 */
export const PhoneDiagrams = ({
  face,
  section,
  highlight,
}: {
  face: ReactNode;
  section: ReactNode;
  highlight: readonly string[];
}) => {
  const [shown, setShown] = useState<"face" | "section">("face");
  const faceRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const key = highlight.join(" ");
  useLayoutEffect(() => {
    if (!key) return;
    const inFace = !!faceRef.current?.querySelector(".is-highlighted");
    const inSection = !!sectionRef.current?.querySelector(".is-highlighted");
    if (inFace !== inSection) setShown(inFace ? "face" : "section");
  }, [key]);
  return (
    <section className="phone-diagrams" aria-label="Diagrams">
      <div className="phone-diagrams-switch" role="group" aria-label="Diagram">
        {(["face", "section"] as const).map((diagram) => (
          <button key={diagram} type="button" aria-pressed={shown === diagram} onClick={() => setShown(diagram)}>
            {diagram === "face" ? "Face-on" : "Section"}
          </button>
        ))}
      </div>
      <div ref={faceRef} className="phone-diagram" hidden={shown !== "face"}>
        {face}
      </div>
      <div ref={sectionRef} className="phone-diagram" hidden={shown !== "section"}>
        {section}
      </div>
    </section>
  );
};

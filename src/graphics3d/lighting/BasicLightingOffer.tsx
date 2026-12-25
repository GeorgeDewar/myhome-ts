import "./BasicLightingOffer.css";

/** Offers to turn realistic lighting off, where the 3D view has been slow with it. */
export const BasicLightingOffer = ({ onAnswer }: { onAnswer: (basic: boolean) => void }) => (
  <div className="basic-lighting-offer" role="status">
    <p>This device may be too slow for realistic lighting. Switch to basic lighting?</p>
    <div>
      <button type="button" onClick={() => onAnswer(false)}>
        Keep realistic
      </button>
      <button type="button" className="is-primary" onClick={() => onAnswer(true)}>
        Switch to basic
      </button>
    </div>
  </div>
);

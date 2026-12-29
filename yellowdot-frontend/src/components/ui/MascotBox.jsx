/**
 * MascotBox.jsx — the KUE BOXS mascot, lid shut or open. The lid lifts when
 * `open` turns true and shuts again when it turns false.
 *
 * Three pictures of the same size, stacked. They are cut from
 * public/icons/source/kueboxs-mascot-master.png, so the character is the same
 * one as the logo. Decorative: whatever holds it must have its own label.
 */
import body from "../../assets/mascot/mascot-body.webp";
import openLid from "../../assets/mascot/mascot-open.webp";
import shutLid from "../../assets/mascot/mascot-lid.webp";
import "./mascotBox.css";

export default function MascotBox({ open, width = 48 }) {
  return (
    <span className={`mascot-box${open ? " mascot-box--open" : ""}`} style={{ width }} aria-hidden="true">
      <img src={openLid} alt="" className="mascot-box__open" draggable={false} />
      <img src={body} alt="" draggable={false} />
      <img src={shutLid} alt="" className="mascot-box__shut" draggable={false} />
    </span>
  );
}

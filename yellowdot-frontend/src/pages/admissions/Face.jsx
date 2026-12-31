/** A round face with initials in a steady colour (Admissions rows and panel). */
import { faceOf } from "./admissionsMeta";

export default function Face({ name, size = 38 }) {
  const f = faceOf(name);
  return (
    <i className="ad-face" aria-hidden="true" style={{ width: size, height: size, background: f.color, fontStyle: "normal", fontSize: size < 36 ? 12 : 13 }}>
      {f.initials}
    </i>
  );
}

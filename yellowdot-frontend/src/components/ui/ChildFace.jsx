/**
 * ChildFace — goes inside an avatar box: the child's photo, filling the box and
 * taking its corners, or the box's own initials when there is no photo.
 */
export default function ChildFace({ photo, children }) {
  if (!photo) return children;
  return <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} />;
}

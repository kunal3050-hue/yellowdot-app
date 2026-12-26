/**
 * capturePhoto — one still from a live camera preview, as a JPEG data URL.
 *
 * Keeps the camera's own proportions. Drawing every frame into a fixed 480x360
 * box squashed the face whenever a phone was held upright, and this is the
 * picture a parent has to recognise.
 */
const LONG_SIDE = 480;

export default function capturePhoto(video) {
  const vw = video.videoWidth  || 480;
  const vh = video.videoHeight || 360;
  const scale = Math.min(1, LONG_SIDE / Math.max(vw, vh));
  const canvas = document.createElement("canvas");
  canvas.width  = Math.round(vw * scale);
  canvas.height = Math.round(vh * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75);
}

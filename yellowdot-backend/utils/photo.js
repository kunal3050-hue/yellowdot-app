/**
 * photo.js — the size rule for photos stored inline on a Firestore document.
 *
 * These used to be cut with `.slice(0, 49_000)`. A base64 JPEG cut short is a
 * damaged picture, and this is the picture a parent is asked to recognise
 * before a child is released. So an oversized photo is refused, never trimmed.
 *
 * The gate camera produces 480x360 JPEGs, well under this limit, and it leaves
 * plenty of room below Firestore's 1 MiB document cap.
 */
const MAX_PHOTO_CHARS = 200_000;

function photoTooLarge(photo) {
  return typeof photo === "string" && photo.length > MAX_PHOTO_CHARS;
}

module.exports = { MAX_PHOTO_CHARS, photoTooLarge };

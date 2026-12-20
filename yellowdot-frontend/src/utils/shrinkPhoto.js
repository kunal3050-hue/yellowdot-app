/**
 * shrinkPhoto.js — shrink a picked photo to a JPEG data URL small enough to
 * store inline on a Firestore document (the server's MAX_PHOTO_CHARS rule in
 * yellowdot-backend/utils/photo.js). Used by Medication and Parent Chat.
 */
export const MAX_PHOTO_CHARS = 200_000;

export function shrinkPhoto(file, maxChars = MAX_PHOTO_CHARS) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 1280, quality = 0.7;
      for (let i = 0; i < 6; i++) {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL("image/jpeg", quality);
        if (out.length <= maxChars) return resolve(out);
        max = Math.round(max * 0.75); quality = Math.max(0.45, quality - 0.08);
      }
      reject(new Error("That photo is too large. Try a closer, simpler picture."));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that photo.")); };
    img.src = url;
  });
}

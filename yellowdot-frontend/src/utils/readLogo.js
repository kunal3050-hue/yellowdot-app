/**
 * Read a chosen picture as a logo: the whole picture, made small enough to
 * send. PNG keeps a clear background; a picture too detailed for that goes as
 * JPG on white. Rejects when the browser cannot open the file.
 */
const SIDE = 600;
const PNG_LIMIT = 1_400_000; // characters, about 1 MB of image

export async function readLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG can have no size of its own.
    const w = img.naturalWidth || SIDE, h = img.naturalHeight || SIDE;
    const scale = Math.min(1, SIDE / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width  = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (png.length <= PNG_LIMIT) return png;
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

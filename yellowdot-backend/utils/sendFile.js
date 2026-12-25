/**
 * sendFile.js — answer with a private file: always a download, never cached,
 * and never re-guessed by the browser.
 */
function sendFile(res, { buffer, contentType, fileName }) {
  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(buffer);
}

module.exports = { sendFile };

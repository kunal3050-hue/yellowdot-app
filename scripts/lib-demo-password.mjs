/**
 * lib-demo-password.mjs — the password step of demo-live.mjs
 * Asked on this computer, with a star for every character and another go after a
 * slip, then typed into loadDemoSchool.js's own hidden prompt on the server. It is
 * never in a command line, a file or a log.
 */
import { spawn } from "child_process";

export const MIN = 10;

/** One key press or paste applied to what is typed so far. */
export function typed(text, chunk) {
  // A paste can arrive wrapped in markers, and arrow keys as escape codes.
  for (const ch of chunk.replace(/\u001b\[[0-9;]*[A-Za-z~]/g, "")) {
    if (ch === "\u0003") return { text, stop: true };
    if (ch === "\r" || ch === "\n") return { text, done: true };
    if (ch === "\u007f" || ch === "\b") text = text.slice(0, -1);
    else if (ch >= " ") text += ch;
  }
  return { text };
}

function askStars(question) {
  const { stdin, stdout } = process;
  return new Promise(ok => {
    let text = "";
    stdout.write(question);
    stdin.setRawMode(true); stdin.setEncoding("utf8"); stdin.resume();
    const onData = chunk => {
      const next = typed(text, chunk);
      stdout.write("\b \b".repeat(text.length) + "*".repeat(next.text.length));
      text = next.text;
      if (!next.done && !next.stop) return;
      stdin.setRawMode(false); stdin.pause(); stdin.off("data", onData); stdout.write("\n");
      if (next.stop) process.exit(130);
      ok(text);
    };
    stdin.on("data", onData);
  });
}

export async function askPassword() {
  if (!process.stdin.isTTY) throw new Error("Run this in a terminal window, so the password can be typed.");
  console.log(`Choose a password for the sample school: at least ${MIN} characters. A star shows for each one.`);
  for (;;) {
    const first = await askStars("New password:  ");
    if (first.length < MIN) { console.log(`That was ${first.length} characters. Please use at least ${MIN}.\n`); continue; }
    if (first !== await askStars("Type it again: ")) { console.log("Those two were different. Please try again.\n"); continue; }
    return first;
  }
}

/** Answers the server's two hidden questions. Resolves true when it says the password is set. */
export function sendPassword(password, [cmd, ...args]) {
  return new Promise(ok => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "inherit"] });
    const questions = ["New password for the sample school: ", "Type it again: "];
    let seen = "";
    const giveUp = setTimeout(() => { console.error("❌ The server did not answer. Nothing more was sent."); p.kill(); }, 60000);
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", d => {
      seen += d;
      if (questions.length && seen.includes(questions[0])) { seen = seen.split(questions.shift()).pop(); p.stdin.write(`${password}\r`); }
    });
    p.on("error", e => { clearTimeout(giveUp); console.error(`❌ ${e.message}`); ok(false); });
    p.on("close", () => {
      clearTimeout(giveUp);
      const said = seen.split(/\r?\n/).find(l => /✅|❌/.test(l));
      console.log(said || "❌ The server could not be reached, or closed the connection. The password was not confirmed.");
      ok(Boolean(said?.includes("✅")));
    });
  });
}

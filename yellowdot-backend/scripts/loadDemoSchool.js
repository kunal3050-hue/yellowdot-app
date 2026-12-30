/**
 * loadDemoSchool.js — puts Little Stars beside the real schools, or takes it away
 * ─────────────────────────────────────────────────────────────────────────────
 * Run through `npm run demo:live` (scripts/demo-live.mjs), which sends the file in.
 *   load              read the file on stdin and replace Little Stars with it
 *   remove            delete Little Stars, its logins and nothing else
 *   password          ask for the private password and set it on the sample logins
 * load and remove only say what they would do unless --confirm is given.
 *
 * What keeps real schools safe:
 *   - checkFile() refuses a file holding anything that is not Little Stars';
 *   - every record about to be written is looked up first, and one that exists
 *     and belongs to another school stops the run before the first write;
 *   - only records that say schoolId "little-stars" are deleted, plus the few
 *     that are filed under Little Stars' own ids;
 *   - logins are only ever the seven sample ones, or .demo ones made during a demo.
 */
const { db, auth } = require("../firebaseAdmin");
const { DEMO_UIDS, SCHOOL_ID, unpack, checkFile } = require("./lib/demoSchoolFile");

const [action = "load"] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const CONFIRM = process.argv.includes("--confirm");
const MIN_PASSWORD = 10;

async function readStdin() {
  const parts = [];
  for await (const p of process.stdin) parts.push(p);
  return Buffer.concat(parts).toString("utf8");
}

/** Found by its id, not its school: only ours if it names no other school. */
const unclaimed = d => !d.data().schoolId || d.data().schoolId === SCHOOL_ID;

/** Every Little Stars record there is now, with whatever is filed under it. */
async function findOwn() {
  const refs = new Map(), add = r => refs.set(r.path, r), meetings = [], logins = new Set();
  const nested = async ref => {
    for (const c of await ref.listCollections()) for (const d of await c.listDocuments()) { add(d); await nested(d); }
  };
  await Promise.all((await db.listCollections()).map(async c => {
    const { docs } = await c.where("schoolId", "==", SCHOOL_ID).get();
    for (const d of docs) {
      add(d.ref);
      if (c.id === "ptms") meetings.push(d.id);
      if (c.id === "users") logins.add(d.id);
    }
    if (["families", "students", "staff", "classes", "parents", "users"].includes(c.id)) await Promise.all(docs.map(d => nested(d.ref)));
  }));
  for (const col of ["ptmSlots", "ptmBookings"]) for (const id of meetings) {
    for (const d of (await db.collection(col).where("ptmId", "==", id).get()).docs) if (unclaimed(d)) add(d.ref);
  }
  const people = [...new Set([...DEMO_UIDS, ...logins])];
  const byId = [db.doc(`tenants/${SCHOOL_ID}`), ...people.flatMap(u => [db.doc(`languagePreferences/${u}`), db.doc(`staffDevices/${u}`)])];
  for (const s of await db.getAll(...byId)) if (s.exists && unclaimed(s)) add(s.ref);
  // Alerts sit in a list under each person; the person's own entry is never written.
  await Promise.all(people.map(u => nested(db.doc(`staffInbox/${SCHOOL_ID}__${u}`))));
  return { refs, logins: [...logins] };
}

/** Records in the file that another school already has. Must be none. */
async function clashes(docs) {
  const out = [];
  for (let i = 0; i < docs.length; i += 300) {
    for (const s of await db.getAll(...docs.slice(i, i + 300).map(d => db.doc(d.path)))) {
      if (!s.exists) continue;
      const parts = s.ref.path.split("/");
      const holder = parts.length === 4 ? (await db.doc(parts.slice(0, 2).join("/")).get()).data() : s.data();
      if (s.ref.path !== `tenants/${SCHOOL_ID}` && holder?.schoolId !== SCHOOL_ID) out.push(s.ref.path);
    }
  }
  return out;
}

async function run(refs, op) {
  const all = [...refs];
  for (let i = 0; i < all.length; i += 400) {
    const batch = db.batch();
    all.slice(i, i + 400).forEach(r => op(batch, r));
    await batch.commit();
  }
}

/** Logins added while showing the school. A real address cannot be one of them. */
async function dropExtraLogins(uids, keep) {
  let n = 0;
  for (const uid of uids) {
    if (keep.includes(uid)) continue;
    const u = await auth.getUser(uid).catch(() => null);
    if (u && /\.demo$/i.test(u.email || "")) { await auth.deleteUser(uid); n++; }
  }
  return n;
}

async function saveLogin({ uid, email, displayName }) {
  const patch = { email, displayName, emailVerified: true, disabled: false };
  try { await auth.updateUser(uid, patch); return false; }
  catch (e) { if (e.code !== "auth/user-not-found") throw e; }
  await auth.createUser({ uid, ...patch });            // no password: nobody can sign in until one is set
  return true;
}

async function load() {
  const file = JSON.parse(await readStdin());
  const bad = checkFile(file);
  if (bad.length) throw new Error(`The file was refused, nothing was changed:\n  ${bad.slice(0, 20).join("\n  ")}`);
  const [taken, own] = await Promise.all([clashes(file.docs), findOwn()]);
  if (taken.length) throw new Error(`Another school has these records, nothing was changed:\n  ${taken.slice(0, 20).join("\n  ")}`);
  for (const l of file.logins) {
    const u = await auth.getUserByEmail(l.email).catch(() => null);
    if (u && u.uid !== l.uid) throw new Error(`${l.email} is already someone's login. Nothing was changed.`);
  }
  console.log(`Little Stars: ${own.refs.size} records there now, ${file.docs.length} to load, ${file.logins.length} logins.`);
  if (!CONFIRM) return console.log("Nothing was changed. Add --confirm to do it.");

  const coming = new Set(file.docs.map(d => d.path));
  await run(file.docs, (b, d) => b.set(db.doc(d.path), unpack(d.data)));
  await run([...own.refs.values()].filter(r => !coming.has(r.path)), (b, r) => b.delete(r));
  const extra = await dropExtraLogins(own.logins, DEMO_UIDS);
  const made = (await Promise.all(file.logins.map(saveLogin))).filter(Boolean).length;
  console.log(`✅ Little Stars is loaded. ${made} logins made, ${extra} extra ones removed.`);
  if (made) console.log("   New logins have no password yet. Set it with: npm run demo:live password");
}

async function remove() {
  const own = await findOwn();
  if (!CONFIRM) return console.log(`Little Stars: ${own.refs.size} records and its logins would be deleted.\nNothing was changed. Add --confirm to do it.`);
  await run(own.refs.values(), (b, r) => b.delete(r));
  const n = await dropExtraLogins([...new Set([...own.logins, ...DEMO_UIDS])], []);
  console.log(`✅ Little Stars is gone: ${own.refs.size} records and ${n} logins deleted.`);
}

/** Typed by the owner, never shown, never in a command line or a log. */
function askHidden(question) {
  return new Promise((ok, no) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return no(new Error("The password has to be typed in, in a terminal."));
    stdout.write(question);
    stdin.setRawMode(true); stdin.setEncoding("utf8"); stdin.resume();
    let text = "";
    stdin.on("data", function typed(chunk) {
      for (const ch of chunk) {
        if (ch === "\u0003") { stdin.setRawMode(false); process.exit(130); }
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false); stdin.pause(); stdin.off("data", typed); stdout.write("\n");
          return ok(text);
        }
        text = ch === "\u007f" || ch === "\b" ? text.slice(0, -1) : text + ch;
      }
    });
  });
}

async function setPassword(password) {
  if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters. Nothing was changed.`);
  for (const uid of DEMO_UIDS) {
    const u = await auth.getUser(uid).catch(() => null);
    if (!u || !/@littlestars\.demo$/.test(u.email || "")) throw new Error("Little Stars is not loaded yet.");
  }
  for (const uid of DEMO_UIDS) await auth.updateUser(uid, { password });
  console.log("✅ Password set. Anyone still signed in with the old one will be signed out within the hour.");
}

async function main() {
  if (action === "load") return load();
  if (action === "remove") return remove();
  if (action !== "password") throw new Error(`Unknown action "${action}".`);
  const first = await askHidden("New password for the sample school: ");
  if (first !== await askHidden("Type it again: ")) throw new Error("They do not match. Nothing was changed.");
  await setPassword(first);
}

module.exports = { setPassword };
if (require.main === module) main().then(() => process.exit(0)).catch(e => { console.error(`❌ ${e.message}`); process.exit(1); });

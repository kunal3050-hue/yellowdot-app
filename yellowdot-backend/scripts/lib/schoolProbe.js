/** Shared by the two checks that one school cannot reach another (npm run demo:check). */
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`;
const DOMAIN = { "demo-school": "demo.local", "little-stars": "littlestars.demo" };

/**
 * Start our own copy of the API without the request limits. With them, most
 * calls came back "too many requests" and a check could pass while testing
 * almost nothing.
 */
async function startApi() {
  const limits = require.resolve("../../middleware/rateLimits");
  const real = require(limits);
  require.cache[limits].exports = Object.fromEntries(Object.entries(real).map(([k, v]) =>
    [k, /Limiter$|Guard$/.test(k) ? (req, res, next) => next() : v]));
  const app = require("../../server");
  const server = app.listen(0, "127.0.0.1");
  await new Promise(ok => server.once("listening", ok));
  return { app, base: `http://127.0.0.1:${server.address().port}` };
}

/** Every /api route the app really has: [{ method, path }]. */
function routesOf(app) {
  const out = [], seen = new Set();
  const walk = stack => stack.forEach(l => {
    if (l.route) {
      for (const path of [].concat(l.route.path)) for (const method of Object.keys(l.route.methods)) {
        const key = `${method} ${path}`;
        if (typeof path === "string" && path.startsWith("/api/") && !seen.has(key)) { seen.add(key); out.push({ method, path }); }
      }
    } else if (l.handle?.stack) walk(l.handle.stack);
  });
  walk(app.router.stack);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

async function token(role, school) {
  const email = `${role}@${DOMAIN[school]}`;
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "demo1234", returnSecureToken: true }) });
  const { idToken, error } = await r.json();
  if (!idToken) throw new Error(`${email}: ${error?.message}`);
  return idToken;
}

/** Run jobs with a few at a time. */
async function pool(jobs, size, fn) {
  const work = jobs[Symbol.iterator]();
  await Promise.all(Array.from({ length: size }, async () => { for (const j of work) await fn(j); }));
}

const fill = (path, id) => path.replace(/:\w+\??/g, encodeURIComponent(id));

module.exports = { startApi, routesOf, token, pool, fill };

/**
 * cctvController.js — CCTV V2 Phase 1 (camera metadata management)
 *
 * GET    /api/cctv/cameras         → list cameras (optional ?classroom=)
 * GET    /api/cctv/cameras/:id     → single camera
 * POST   /api/cctv/cameras         → add camera
 * PUT    /api/cctv/cameras/:id     → update camera (partial merge)
 * DELETE /api/cctv/cameras/:id     → delete camera
 * POST   /api/cctv/cameras/test    → TCP reachability test (no streaming)
 *
 * Accepts camelCase and snake_case in request bodies. Passwords are never
 * returned to the client (masked). No streaming logic lives here.
 */

const { db }    = require("../firebaseAdmin");
const svc       = require("../services/cctvService");
const testSvc   = require("../services/cameraTestService");
const verifySvc = require("../services/cameraVerifyService");
const resolver  = require("../services/cctvAccessResolver");
const { cameraLimitFor } = require("../services/planLimits");
const session   = require("../services/streamSessionService");
const securitySvc   = require("../services/securityService");
const studentSvc    = require("../services/studentService");
const parentSettings = require("../services/cctvParentSettingsService");
const { checkTenantAccess } = require("../middleware/tenantRecordAccess");

const DEFAULT_SCHOOL_ID  = process.env.SCHOOL_ID || "yd-main";
const { getActiveTimelineEntry } = resolver;

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId || "",
    actorUserId: req.user?.userId   || "system",
  };
}

// Working cameras first, so a child is never given one that is switched off
// while another covers the same class.
const onFirst = cameras => [...cameras].sort((a, b) => resolver.isSwitchedOff(a) - resolver.isSwitchedOff(b));

function logErr(route, e) { console.error(`[${route}]`, e.message); }

function pick(body, camel, snake) {
  const v = body[camel] !== undefined ? body[camel] : body[snake];
  return v !== undefined ? v : undefined;
}

// Strip the password before sending a camera to the client. Also scrubs any
// credentials embedded in streamUrl / mainStreamUrl / liveStreamUrl (e.g.
// "rtsp://user:pass@host") -- cctvService now parses these out of streamUrl
// at write time, but this is a defense-in-depth net for any record that
// predates that fix, or a legacy (no-IP) camera whose derived stream URLs
// can otherwise inherit whatever was stored in streamUrl verbatim.
function scrubUrlCreds(url) {
  return typeof url === "string"
    ? url.replace(/^(\w+:\/\/)([^:/@\s]+):([^@\s]+)@/, "$1$2:••••••••@")
    : url;
}
function mask(cam) {
  return {
    ...cam,
    password:      cam.password ? "••••••••" : "",
    streamUrl:     scrubUrlCreds(cam.streamUrl),
    mainStreamUrl: scrubUrlCreds(cam.mainStreamUrl),
    liveStreamUrl: scrubUrlCreds(cam.liveStreamUrl),
    stream_url:    scrubUrlCreds(cam.stream_url), // snake_case alias -- docToCamera emits both
  };
}

// ── GET /api/cctv/cameras ──────────────────────────────────────────
async function getCameras(req, res) {
  try {
    const user = req.user || {};
    const { schoolId } = resolveCtx(req);
    const { classroom } = req.query;

    // Bypass roles fetch across all centers; everyone else is scoped to their center.
    const bypassCenter = resolver.BYPASS_ROLES.has(user.role);
    let cameras = await svc.getAll({
      schoolId,
      centerId: bypassCenter ? undefined : (user.centerId || ""),
    });

    // Apply role-based visibility (center + classroom scoping via resolver).
    cameras = resolver.filterViewableCameras(user, cameras);

    if (classroom && classroom !== "All") {
      cameras = cameras.filter(c =>
        (c.classrooms || (c.classroom ? [c.classroom] : []))
          .map(x => (x || "").toLowerCase())
          .includes(classroom.toLowerCase())
      );
    }
    res.json(cameras.map(mask));
  } catch (e) {
    logErr("GET /api/cctv/cameras", e);
    res.status(500).json({ error: "Failed to fetch cameras.", details: e.message });
  }
}

// ── GET /api/cctv/cameras/:id ──────────────────────────────────────
async function getCamera(req, res) {
  try {
    const user = req.user || {};
    const cam = await svc.getOne(req.params.id);
    if (!cam || cam.deleted) return res.status(404).json({ success: false, message: "Camera not found." });
    const decision = resolver.canViewCamera(user, cam);
    if (!decision.allowed) return res.status(403).json({ success: false, error: "Not authorised to view this camera.", reason: decision.reason });
    res.json(mask(cam));
  } catch (e) {
    logErr("GET /api/cctv/cameras/:id", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/cctv/cameras ─────────────────────────────────────────
async function addCamera(req, res) {
  try {
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const body = req.body || {};

    const cameraName = pick(body, "cameraName", "camera_name")?.trim();
    const cameraCode = pick(body, "cameraCode", "camera_code")?.trim();
    const classroom  = pick(body, "classroom",  "classroom")?.trim();
    const streamUrl  = pick(body, "streamUrl",  "stream_url")?.trim();
    const classrooms = Array.isArray(body.classrooms) ? body.classrooms : undefined;

    const timeline = Array.isArray(body.timeline) ? body.timeline : [];
    if (!cameraName) return res.status(400).json({ success: false, message: "cameraName is required." });
    if (!timeline.length && !classroom && !(classrooms && classrooms.length))
      return res.status(400).json({ success: false, message: "At least one classroom time slot (timeline) is required." });
    if (!streamUrl)  return res.status(400).json({ success: false, message: "streamUrl is required." });

    const limit = await cameraLimitFor(req.tenant);
    if (limit) return res.status(409).json({ success: false, ...limit });

    const camera = await svc.create(
      {
        cameraCode,
        cameraName,
        classroom,
        classrooms,
        timeline:   Array.isArray(body.timeline) ? body.timeline : [],
        brand:      pick(body, "brand",      "brand")      || "Other",
        ip:         pick(body, "ip",         "ip")         || "",
        port:       String(pick(body, "port", "port")      || "554"),
        streamUrl,
        username:   pick(body, "username",   "username")   || "",
        password:   pick(body, "password",   "password")   || "",
        channel:    String(pick(body, "channel", "channel") || "1"),
        streamType: pick(body, "streamType", "stream_type") || "RTSP",
        status:     pick(body, "status",     "status")     || "Active",
      },
      { schoolId, centerId, actorUserId }
    );

    res.json({ success: true, message: "Camera added.", id: camera.cameraId, camera: mask(camera) });
  } catch (e) {
    if (e.code === "DUPLICATE_CAMERA_CODE") {
      return res.status(409).json({ success: false, error: e.message });
    }
    logErr("POST /api/cctv/cameras", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── PUT /api/cctv/cameras/:id ──────────────────────────────────────
async function updateCamera(req, res) {
  try {
    const { actorUserId } = resolveCtx(req);
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, message: "Camera ID required." });

    const existing = await svc.getOne(id);
    if (!checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, message: "Camera not found." });
    }

    const body = req.body || {};
    const updates = {};
    const set = (camel, snake) => {
      const v = pick(body, camel, snake);
      if (v !== undefined) updates[camel] = v;
    };
    set("cameraCode",  "camera_code");
    set("cameraName",  "camera_name");
    set("classroom",   "classroom");
    set("brand",       "brand");
    set("ip",          "ip");
    set("port",        "port");
    set("streamUrl",   "stream_url");
    set("username",    "username");
    set("channel",     "channel");
    set("streamType",  "stream_type");
    set("status",      "status");
    if (Array.isArray(body.timeline))   updates.timeline   = body.timeline;
    if (Array.isArray(body.classrooms)) updates.classrooms = body.classrooms;
    // Only overwrite the password when a non-empty value is supplied.
    if (body.password && body.password.trim() && body.password !== "••••••••") {
      updates.password = body.password.trim();
    }

    const camera = await svc.update(id, updates, { updatedBy: actorUserId });
    if (!camera) return res.status(404).json({ success: false, message: "Camera not found." });
    res.json({ success: true, message: "Camera updated.", camera: mask(camera) });
  } catch (e) {
    if (e.code === "DUPLICATE_CAMERA_CODE") {
      return res.status(409).json({ success: false, error: e.message });
    }
    logErr("PUT /api/cctv/cameras/:id", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── DELETE /api/cctv/cameras/:id ───────────────────────────────────
async function deleteCamera(req, res) {
  try {
    const { actorUserId } = resolveCtx(req);
    const { id } = req.params;
    if (!id) return res.status(400).json({ success: false, message: "Camera ID required." });

    const existing = await svc.getOne(id);
    if (!checkTenantAccess(req, existing).allowed) {
      return res.status(404).json({ success: false, message: "Camera not found." });
    }

    const deleted = await svc.remove(id, { actorUserId });   // soft delete
    if (!deleted) return res.status(404).json({ success: false, message: "Camera not found." });
    res.json({ success: true, message: "Camera deleted." });
  } catch (e) {
    logErr("DELETE /api/cctv/cameras/:id", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/cctv/cameras/test ────────────────────────────────────
// TCP reachability only — NO stream. Resolution order (prefer structured fields):
//   1. explicit { ip, port } in the body              (live form values)
//   2. { cameraId } → saved camera's ip/port          (preferred for records)
//   3. saved camera's streamUrl, or body.streamUrl    (legacy fallback)
async function testConnection(req, res) {
  try {
    const body = req.body || {};
    let ip   = (body.ip   || "").trim();
    let port = body.port != null ? String(body.port).trim() : "";
    let streamUrl = (body.streamUrl || body.stream_url || "").trim();

    // If a cameraId is given and no explicit ip, pull structured fields from the record.
    if (!ip && body.cameraId) {
      const cam = await svc.getOne(body.cameraId);
      if (!checkTenantAccess(req, cam).allowed) {
        return res.status(404).json({ success: false, message: "Camera not found." });
      }
      ip   = (cam.ip   || "").trim();
      port = (cam.port || "").trim() || port;
      if (!streamUrl) streamUrl = cam.streamUrl || "";
    }

    let result;
    if (ip) {
      // Preferred: test the saved/structured IP + port.
      result = await testSvc.testHostPort(ip, port || 554);
    } else if (streamUrl) {
      // Legacy fallback: parse host:port out of the stored URL.
      result = await testSvc.testConnection(streamUrl);
    } else {
      return res.status(400).json({ success: false, message: "Provide ip (+port), cameraId, or streamUrl." });
    }

    res.json({
      success: true,
      reachable: result.reachable,
      message: result.message,
      host: result.host || null,
      port: result.port || null,
      ms: result.ms || null,
      source: result.source || null,   // "ip-port" | "stream-url" — which path was tested
      note: "Network Reachability Test Only — does not verify camera credentials or video stream.",
    });
  } catch (e) {
    logErr("POST /api/cctv/cameras/test", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/cctv/cameras/verify ──────────────────────────────────
// REAL camera verification: TCP + RTSP auth + channel + stream (via ffmpeg).
// Body: { cameraId } (preferred — uses stored+decrypted creds) OR an inline
// camera object { brand, ip, port, channel, username, password, streamUrl }.
async function verifyCamera(req, res) {
  try {
    const body = req.body || {};
    let cam;
    if (body.cameraId) {
      // Tenant-check with the unmasked getOne() first -- only fetch the
      // decrypted secret (getOneWithSecret) once we know the caller's own
      // school actually owns this camera.
      const existing = await svc.getOne(body.cameraId);
      if (!checkTenantAccess(req, existing).allowed) {
        return res.status(404).json({ success: false, message: "Camera not found." });
      }
      cam = await svc.getOneWithSecret(body.cameraId); // decrypted password, server-side only
      if (!cam) return res.status(404).json({ success: false, message: "Camera not found." });
    } else {
      cam = {
        brand:    body.brand,    ip:       body.ip,       port:     body.port,
        channel:  body.channel,  username: body.username, password: body.password,
        streamUrl: body.streamUrl || body.stream_url,
      };
    }

    const result = await verifySvc.verifyCamera(cam);
    // result.checks + message are safe; never echo the password or auth URL.
    res.json({ success: true, ...result });
  } catch (e) {
    logErr("POST /api/cctv/cameras/verify", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/cctv/cameras/:id/live-token ──────────────────────────
// Staff Live View. Authz via cctvAccessResolver (role + classroom scope).
// Returns engine HLS/WebRTC URL + short-lived token. NEVER returns RTSP/creds.
async function liveToken(req, res) {
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  try {
    const user = req.user || {};
    const cam = await svc.getOne(req.params.id);   // masked (no password)
    if (!cam || cam.deleted) return res.status(404).json({ success: false, message: "Camera not found." });

    let decision = resolver.canViewCamera(
      { role: user.role, schoolId: user.schoolId, centerId: user.centerId, classrooms: user.classrooms || [] },
      cam
    );
    // Not part of canViewCamera: a camera that is off must still be listed in set-up.
    if (decision.allowed && resolver.isSwitchedOff(cam)) decision = { allowed: false, reason: "camera-off" };
    if (!decision.allowed) {
      await session.audit("LIVE_VIEW_DENIED", {
        userId: user.userId, userName: user.name || "", userEmail: user.email || "",
        role: user.role, kind: "staff", reason: decision.reason || "unspecified",
        cameraId: cam.cameraId, cameraName: cam.cameraName || "",
        classroom: cam.classroom, schoolId: user.schoolId, centerId: cam.centerId, ip: req.ip,
      }, nowISO);
      return res.status(403).json({ success: false, error: decision.reason === "camera-off" ? "This camera is switched off." : "Not authorized to view this camera.", reason: decision.reason });
    }

    const engine = process.env.CCTV_STREAM_ENGINE_URL;
    if (!engine) {
      return res.status(503).json({ success: false, error: "ENGINE_NOT_PROVISIONED",
        message: "Live stream engine is not configured yet." });
    }

    // A renewal keeps the picture running past the token's two minutes. Access
    // was checked again above; only the log entry is not repeated.
    const renewToken = req.body?.renewToken;
    const continued = typeof renewToken === "string"
      ? session.renewableSession(renewToken, { subjectId: user.userId, cameraId: cam.cameraId }, nowMs)
      : null;

    const t = session.issueToken({
      subjectId: user.userId, kind: "staff", cameraId: cam.cameraId,
      mediaMtxPath: cam.mediaMtxPath, centerId: cam.centerId, classroom: cam.classroom,
      sessionId: continued,
    }, nowMs);

    if (!continued) {
      await session.audit("LIVE_VIEW_STARTED", {
        userId: user.userId, userName: user.name || "", userEmail: user.email || "",
        role: user.role, kind: "staff", cameraId: cam.cameraId, cameraName: cam.cameraName || "",
        classroom: cam.classroom, schoolId: user.schoolId, centerId: cam.centerId, sessionId: t.sessionId, ip: req.ip,
      }, nowISO);
    }

    const base = engine.replace(/\/+$/, "");
    res.json({
      success: true,
      cameraId: cam.cameraId,
      protocol: "hls",
      hlsUrl:    `${base}/${cam.mediaMtxPath}/index.m3u8`,
      webrtcUrl: `${base}/${cam.mediaMtxPath}/whep`,
      token: t.token,
      expiresIn: t.expiresIn,
      sessionId: t.sessionId,
    });
  } catch (e) {
    logErr("POST /api/cctv/cameras/:id/live-token", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /api/cctv/cameras/:id/live-stop ───────────────────────────
async function liveStop(req, res) {
  const nowISO = new Date().toISOString();
  try {
    const user = req.user || {};
    await session.audit("LIVE_VIEW_STOPPED", {
      userId: user.userId, userName: user.name || "", userEmail: user.email || "",
      role: user.role, cameraId: req.params.id, schoolId: user.schoolId,
      sessionId: req.body?.sessionId || "", ip: req.ip,
    }, nowISO);
    res.json({ success: true, stopped: true });
  } catch (e) {
    logErr("POST /api/cctv/cameras/:id/live-stop", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── POST /internal/cctv/auth ───────────────────────────────────────
// MediaMTX auth hook. Validates the stream token against the requested path.
// Not behind staff auth (the media server calls it) — it validates the token.
//
// Action model:
//   • publish / api / metrics / pprof / playback from LOCALHOST → allow.
//     The internal FFmpeg copy-remux publishes to rtsp://localhost:8554/<path>;
//     it has no CRM token and must not need one. Only the stream engine itself
//     (same host) can publish, so localhost is the trust boundary.
//   • read (a viewer requesting HLS/WebRTC) → REQUIRE a valid CRM stream token.
//   • publish from any non-localhost IP → deny (no external publishers allowed).
function isLocalhost(ip) {
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

async function streamAuthHook(req, res) {
  const nowMs = Date.now();
  try {
    const body = req.body || {};
    const action = (body.action || "read").toLowerCase();
    const ip     = body.ip || "";

    // Non-read actions (publish/api/metrics/…) are internal-only → localhost allow, else deny.
    if (action !== "read") {
      if (isLocalhost(ip)) return res.status(200).json({ ok: true });
      return res.status(401).json({ error: "publish-not-allowed" });
    }

    // read → must carry a valid CRM stream token bound to this path.
    const path = body.path || "";
    const token = body.token || (body.query && /(?:^|&)token=([^&]+)/.exec(body.query)?.[1]) || "";
    const result = session.verifyToken(token, path, nowMs);
    if (!result.valid) return res.status(401).json({ error: result.reason });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(401).json({ error: "auth-error" });
  }
}

// ── POST /api/cctv/parent/live-token ───────────────────────────────
// Parent Live View. Guards: parent↔child link · school-hours window ·
// child CHECKED_IN today · camera ∈ child's classroom. Presence re-checked
// on every (short-lived) token, so access auto-revokes ~2 min after checkout.
async function parentLiveToken(req, res) {
  const nowMs = Date.now();
  const nowISO = new Date(nowMs).toISOString();
  const user = req.user || {};
  // `reason` is what makes a denial diagnosable after the fact — without it the
  // audit trail records that access was refused but never why.
  const auditDeny = (reason, childId, ctx = {}) => session.audit("LIVE_VIEW_DENIED", {
    userId: user.userId, userName: user.name || "", userEmail: user.email || "",
    role: "parent", kind: "parent", reason: reason || "unspecified",
    cameraId: ctx.cameraId || req.body?.cameraId || "",
    // Whatever context is resolved by the time of the denial. A denial row that
    // names the classroom and centre is actionable; one with three dashes sends
    // whoever reads it back to the database to work out who was refused and over
    // which camera.
    cameraName: ctx.cameraName || "", classroom: ctx.classroom || "", centerId: ctx.centerId || "",
    schoolId: user.schoolId, childId: childId || "", ip: req.ip,
  }, nowISO);

  try {
    if (user.role !== "parent") {
      return res.status(403).json({ success: false, error: "Parent endpoint only.", reason: "not-parent" });
    }
    const linkedId = user.student?.studentId;
    if (!linkedId) { await auditDeny("not-linked"); return res.status(403).json({ success: false, error: "No student linked to this account.", reason: "not-linked" }); }

    const child = await studentSvc.getOne(linkedId);
    if (!child) { await auditDeny("child-missing", linkedId); return res.status(404).json({ success: false, error: "Linked student not found.", reason: "child-missing" }); }

    // School-hours / master switch, as set by the child's own school
    const window = await parentSettings.isParentViewingOpen(child.schoolId);
    if (!window.open) {
      await auditDeny(window.reason, linkedId);
      return res.status(403).json({ success: false, error: "Live viewing is not available right now.", reason: window.reason });
    }

    // Presence
    const childCtx = { studentId: linkedId, classroom: child.class || child.Class || "", centerId: child.centerId || child.center || "", schoolId: child.schoolId };
    const presence = await securitySvc.getChildStatus(linkedId, { schoolId: child.schoolId, centerId: childCtx.centerId });

    // Resolve target camera.
    // When a cameraId is supplied explicitly (parent picked from the list), use it.
    // Otherwise find the camera whose timeline has an active slot for the child's
    // classroom right now. Falls back to static classrooms[] for cameras without a
    // timeline (backward-compatible with pre-timeline records).
    const now = new Date(nowMs);
    let cam;
    if (req.body?.cameraId) {
      cam = await svc.getOne(req.body.cameraId);
    } else {
      const all = await svc.getAll({ schoolId: child.schoolId, centerId: childCtx.centerId });
      const childRoom = (childCtx.classroom || "").toLowerCase();
      cam = onFirst(all).find(c => {
        if (c.deleted) return false;
        if (Array.isArray(c.timeline) && c.timeline.length) {
          const entry = getActiveTimelineEntry(c, now);
          return entry && entry.classroom.toLowerCase() === childRoom;
        }
        return (c.classrooms || [c.classroom]).map(x => (x||"").toLowerCase()).includes(childRoom);
      });
    }
    if (!cam || cam.deleted) { await auditDeny("no-camera", linkedId, { classroom: childCtx.classroom, centerId: childCtx.centerId }); return res.status(404).json({ success: false, error: "No camera available for your child's classroom.", reason: "no-camera" }); }

    const decision = resolver.canParentViewCamera(childCtx, presence, cam, { schoolHoursOpen: window.open, now });
    if (!decision.allowed) {
      await auditDeny(decision.reason, linkedId, {
        cameraId: cam.cameraId, cameraName: cam.cameraName || "",
        classroom: cam.classroom || childCtx.classroom, centerId: cam.centerId || childCtx.centerId,
      });
      const msg = decision.reason === "child-not-present" ? "Your child has not checked in yet."
                : decision.reason === "child-checked-out" ? "Your child has checked out for today."
                : decision.reason === "camera-off"        ? "This camera is currently unavailable."
                : decision.reason === "no-active-slot"    ? "No classroom session is scheduled for this camera right now."
                : "Live view is not available for your child right now.";
      return res.status(403).json({ success: false, error: msg, reason: decision.reason });
    }

    const engine = process.env.CCTV_STREAM_ENGINE_URL;
    if (!engine) {
      await auditDeny("engine-not-provisioned", linkedId, {
        cameraId: cam.cameraId, cameraName: cam.cameraName || "",
        classroom: cam.classroom, centerId: cam.centerId,
      });
      return res.status(503).json({
        success: false, error: "ENGINE_NOT_PROVISIONED",
        message: "Live streaming is not enabled yet.", reason: "engine-not-provisioned",
      });
    }

    const t = session.issueToken({
      subjectId: user.userId, kind: "parent", cameraId: cam.cameraId,
      mediaMtxPath: cam.mediaMtxPath, centerId: cam.centerId, classroom: cam.classroom, childId: linkedId,
    }, nowMs);
    await session.audit("LIVE_VIEW_STARTED", {
      userId: user.userId, userName: user.name || "", userEmail: user.email || "",
      role: "parent", kind: "parent", cameraId: cam.cameraId, cameraName: cam.cameraName || "",
      classroom: cam.classroom, schoolId: child.schoolId, centerId: cam.centerId, childId: linkedId, sessionId: t.sessionId, ip: req.ip,
    }, nowISO);

    const base = engine.replace(/\/+$/, "");
    res.json({
      success: true, cameraId: cam.cameraId, classroom: cam.classroom, protocol: "hls",
      hlsUrl: `${base}/${cam.mediaMtxPath}/index.m3u8`, webrtcUrl: `${base}/${cam.mediaMtxPath}/whep`,
      token: t.token, expiresIn: t.expiresIn, sessionId: t.sessionId,
    });
  } catch (e) {
    logErr("POST /api/cctv/parent/live-token", e);
    res.status(500).json({ success: false, error: e.message, reason: "server-error" });
  }
}

// ── GET /api/cctv/parent/cameras ───────────────────────────────────
// Returns cameras in the authenticated parent's child's classroom.
// Safe fields only — no RTSP URLs, no credentials.
async function parentCameras(req, res) {
  try {
    const user = req.user || {};
    if (user.role !== "parent") return res.status(403).json({ success: false, error: "Parent endpoint only." });
    const linkedId = user.student?.studentId;
    if (!linkedId) return res.status(403).json({ success: false, error: "No student linked to this account.", reason: "not-linked" });

    const child = await studentSvc.getOne(linkedId);
    if (!child) return res.status(404).json({ success: false, error: "Linked student not found." });

    const classroom = child.class || child.Class || "";
    const all = await svc.getAll({ schoolId: child.schoolId, centerId: child.centerId || child.center || "" });
    const cams = onFirst(all)
      .filter(c => !c.deleted && (c.classrooms || [c.classroom]).map(x => (x||"").toLowerCase()).includes(classroom.toLowerCase()))
      .map(c => ({ cameraId: c.cameraId, cameraName: c.cameraName, classroom: c.classroom, status: c.status }));

    res.json({ success: true, classroom, cameras: cams });
  } catch (e) {
    logErr("GET /api/cctv/parent/cameras", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── GET/PUT /api/cctv/parent/settings (admin) ──────────────────────
async function getParentSettings(req, res) {
  try { res.json({ success: true, settings: await parentSettings.getSettings(resolveCtx(req).schoolId) }); }
  catch (e) { logErr("GET /api/cctv/parent/settings", e); res.status(500).json({ success: false, error: e.message }); }
}
async function updateParentSettings(req, res) {
  try {
    const { schoolId, actorUserId } = resolveCtx(req);
    const saved = await parentSettings.saveSettings(schoolId, req.body || {}, actorUserId);
    res.json({ success: true, settings: saved });
  } catch (e) { logErr("PUT /api/cctv/parent/settings", e); res.status(500).json({ success: false, error: e.message }); }
}

// ── GET /api/cctv/audit-logs ───────────────────────────────────────
// Super Admin audit trail: who watched which camera and when, at the caller's
// own school. Entries written before schoolId was recorded are matched by
// their camera; an old entry with neither belongs to no school we can name.
// Supports optional query params: date (YYYY-MM-DD), role, event.
async function getAuditLogs(req, res) {
  try {
    const { date, role, event: evtFilter } = req.query;

    let q = db.collection("cctvAuditLogs").orderBy("ts", "desc");

    if (date) {
      q = q.where("ts", ">=", `${date}T00:00:00.000Z`)
            .where("ts", "<=", `${date}T23:59:59.999Z`);
    }

    const snap = await q.limit(1000).get();
    const { schoolId } = resolveCtx(req);
    const ownCameras = new Set(
      (await svc.getAll({ schoolId, includeDeleted: true })).map(c => c.cameraId)
    );
    let logs = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(l => (l.schoolId ? l.schoolId === schoolId : ownCameras.has(l.cameraId)));

    if (role)      logs = logs.filter(l => l.role  === role);
    if (evtFilter) logs = logs.filter(l => l.event === evtFilter);

    // Pair STARTED → STOPPED by sessionId to compute view duration
    const stoppedAt = {};
    logs.forEach(l => { if (l.event === "LIVE_VIEW_STOPPED" && l.sessionId) stoppedAt[l.sessionId] = l.ts; });

    const enriched = logs.map(l => {
      if (l.event === "LIVE_VIEW_STARTED" && l.sessionId && stoppedAt[l.sessionId]) {
        const durationSec = Math.round((new Date(stoppedAt[l.sessionId]) - new Date(l.ts)) / 1000);
        return { ...l, durationSec };
      }
      return l;
    });

    res.json({ success: true, logs: enriched.slice(0, 500), total: enriched.length });
  } catch (e) {
    logErr("GET /api/cctv/audit-logs", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

module.exports = {
  getCameras,
  getCamera,
  parentCameras,
  verifyCamera,
  liveToken,
  liveStop,
  streamAuthHook,
  parentLiveToken,
  getParentSettings,
  updateParentSettings,
  getAuditLogs,
  addCamera,
  updateCamera,
  deleteCamera,
  testConnection,
};

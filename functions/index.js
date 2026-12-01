// Scheduled cleanup of abandoned online rooms. Requires the Blaze plan.
// Deploy: firebase deploy --only functions  (after: firebase use chess-e5ed6)
const { onSchedule } = require("firebase-functions/v2/scheduler");
const admin = require("firebase-admin");
admin.initializeApp();
exports.cleanupRooms = onSchedule({ schedule: "every 24 hours", region: "europe-west1", timeoutSeconds: 300 }, async () => {
  const db = admin.database();
  const snap = await db.ref("rooms").get();
  const now = Date.now(); const del = {};
  snap.forEach((c) => {
    const r = c.val() || {};
    const last = r.lastMoveAt || r.createdAt || 0;
    const idle = now - last;
    if ((r.status === "over" && idle > 864e5) || idle > 7 * 864e5) del[c.key] = null;
  });
  const n = Object.keys(del).length;
  if (n) await db.ref("rooms").update(del);
  console.log("cleanupRooms removed " + n + " room(s)");
});

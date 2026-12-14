import { Router } from "express";
import crypto from "crypto";
import { q, one, rows, wrap, bad, audit, normPhone } from "../util.js";
import { hashDeviceToken } from "./mobile.js";
import { DeviceCreateSchema } from "../dialPolicy.js";

const r = Router();

// List dialable devices (never returns fcm_token or token hashes)
r.get(
  "/dialable",
  wrap(async (req, res) => {
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const list = await rows(
      `SELECT d.id, d.name, d.sim_number AS "simNumber", d.user_id, u.full_name AS user_name, d.last_seen_at AS "lastSeenAt", d.dial_capable AS "dialCapable"
       FROM mobile_devices d
       JOIN users u ON u.id=d.user_id
       WHERE d.tenant_id=$1
         AND d.revoked=false
         AND d.dial_capable=true
         AND d.fcm_token IS NOT NULL
         AND ($2::boolean OR d.user_id=$3)
       ORDER BY d.last_seen_at DESC NULLS LAST`,
      [req.user.tid, isAdmin, req.user.uid]
    );
    res.json(list);
  })
);

// List all non-revoked registered devices (admin sees tenant; members see own)
r.get(
  "/",
  wrap(async (req, res) => {
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const list = await rows(
      `SELECT d.id, d.name, d.sim_number AS "simNumber", d.user_id, u.full_name AS user_name, d.dial_capable AS "dialCapable",
       (d.fcm_token IS NOT NULL) AS "hasPushToken", d.fcm_token_updated_at AS "fcmTokenUpdatedAt",
       d.last_seen_at AS "lastSeenAt", d.created_at AS "createdAt"
       FROM mobile_devices d
       JOIN users u ON u.id=d.user_id
       WHERE d.tenant_id=$1 AND d.revoked=false AND ($2::boolean OR d.user_id=$3)
       ORDER BY d.created_at DESC`,
      [req.user.tid, isAdmin, req.user.uid]
    );
    res.json(list);
  })
);

// Pair / generate an Android device token (shown once on creation)
r.post(
  "/",
  wrap(async (req, res) => {
    const parsed = DeviceCreateSchema.safeParse(req.body || {});
    if (!parsed.success) throw bad("Device name (2-80 chars) is required");
    const sim = parsed.data.simNumber ? normPhone(parsed.data.simNumber) || null : null;
    const rawToken = crypto.randomBytes(32).toString("hex");
    const d = await one(
      `INSERT INTO mobile_devices(tenant_id,user_id,name,sim_number,device_token_hash)
       VALUES($1,$2,$3,$4,$5) RETURNING id, name, sim_number AS "simNumber", dial_capable AS "dialCapable", created_at AS "createdAt"`,
      [req.user.tid, req.user.uid, parsed.data.name, sim, hashDeviceToken(rawToken)]
    );
    await audit(req, "device.pair", "mobile_device", d.id, { name: d.name });
    res.status(201).json({ ...d, deviceToken: rawToken });
  })
);

r.delete(
  "/:id",
  wrap(async (req, res) => {
    const isAdmin = ["admin", "sub_admin"].includes(req.user.role);
    const d = await one(
      "UPDATE mobile_devices SET revoked=true, fcm_token=NULL, dial_capable=false WHERE id=$1 AND tenant_id=$2 AND ($3::boolean OR user_id=$4) RETURNING id",
      [req.params.id, req.user.tid, isAdmin, req.user.uid]
    );
    if (!d) throw bad("Device not found", 404);
    await audit(req, "device.revoke", "mobile_device", d.id);
    res.json({ ok: true });
  })
);

export default r;

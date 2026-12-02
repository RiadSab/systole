import { createHash, randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import { staff } from "./db.js";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(24).toString("hex");

/** Requires "Authorization: Bearer <token>" from a registered staff member. */
export const requireStaff: RequestHandler = async (req, res, next) => {
  const token = req.get("authorization")?.replace(/^Bearer /, "");
  const member = token ? await staff.findOne({ tokenHash: hashToken(token) }) : null;
  if (!member) {
    res.status(401).json({ error: "Unknown or missing staff token" });
    return;
  }
  res.locals.staff = member;
  next();
};

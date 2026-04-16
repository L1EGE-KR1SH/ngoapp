import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";

import { prisma } from "../db/prisma";
import { signAccessToken, verifyAccessToken, verifyRefreshToken } from "../services/tokenService";

const accessCookieName = "accessToken";
const refreshCookieName = "refreshToken";

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function cookieOptions() {
  const secure = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const accessToken = req.cookies?.[accessCookieName];
  if (!accessToken || typeof accessToken !== "string") {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const payload = verifyAccessToken(accessToken);
    req.auth = { userId: payload.sub, role: payload.role };
    return next();
  } catch (e: any) {
    // Attempt refresh on expiration (transparent session renewal).
    const isExpired = e?.name === "TokenExpiredError";
    if (!isExpired) return res.status(401).json({ error: "Unauthorized" });

    const refreshToken = req.cookies?.[refreshCookieName];
    if (!refreshToken || typeof refreshToken !== "string") {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const refreshPayload = verifyRefreshToken(refreshToken);
      const refreshRow = await prisma.refreshToken.findUnique({ where: { jti: refreshPayload.jti } });
      if (!refreshRow) return res.status(401).json({ error: "Unauthorized" });
      if (refreshRow.revokedAt) return res.status(401).json({ error: "Unauthorized" });
      if (refreshRow.expiresAt.getTime() < Date.now()) return res.status(401).json({ error: "Unauthorized" });
      if (refreshRow.tokenHash !== sha256(refreshToken)) return res.status(401).json({ error: "Unauthorized" });

      const newAccessToken = signAccessToken({ sub: refreshPayload.sub, role: refreshPayload.role });
      res.cookie(accessCookieName, newAccessToken, {
        ...cookieOptions(),
        maxAge: 15 * 60 * 1000,
      });

      req.auth = { userId: refreshPayload.sub, role: refreshPayload.role };
      return next();
    } catch (_e) {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }
}


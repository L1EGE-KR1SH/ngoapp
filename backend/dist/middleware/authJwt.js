"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAuth = requireAuth;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = require("../db/prisma");
const tokenService_1 = require("../services/tokenService");
const accessCookieName = "accessToken";
const refreshCookieName = "refreshToken";
function sha256(value) {
    return crypto_1.default.createHash("sha256").update(value).digest("hex");
}
function cookieOptions() {
    const secure = process.env.NODE_ENV === "production";
    return {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: "/",
    };
}
async function requireAuth(req, res, next) {
    const accessToken = req.cookies?.[accessCookieName];
    if (!accessToken || typeof accessToken !== "string") {
        return res.status(401).json({ error: "Unauthorized" });
    }
    try {
        const payload = (0, tokenService_1.verifyAccessToken)(accessToken);
        req.auth = { userId: payload.sub, role: payload.role };
        return next();
    }
    catch (e) {
        // Attempt refresh on expiration (transparent session renewal).
        const isExpired = e?.name === "TokenExpiredError";
        if (!isExpired)
            return res.status(401).json({ error: "Unauthorized" });
        const refreshToken = req.cookies?.[refreshCookieName];
        if (!refreshToken || typeof refreshToken !== "string") {
            return res.status(401).json({ error: "Unauthorized" });
        }
        try {
            const refreshPayload = (0, tokenService_1.verifyRefreshToken)(refreshToken);
            const refreshRow = await prisma_1.prisma.refreshToken.findUnique({ where: { jti: refreshPayload.jti } });
            if (!refreshRow)
                return res.status(401).json({ error: "Unauthorized" });
            if (refreshRow.revokedAt)
                return res.status(401).json({ error: "Unauthorized" });
            if (refreshRow.expiresAt.getTime() < Date.now())
                return res.status(401).json({ error: "Unauthorized" });
            if (refreshRow.tokenHash !== sha256(refreshToken))
                return res.status(401).json({ error: "Unauthorized" });
            const newAccessToken = (0, tokenService_1.signAccessToken)({ sub: refreshPayload.sub, role: refreshPayload.role });
            res.cookie(accessCookieName, newAccessToken, {
                ...cookieOptions(),
                maxAge: 15 * 60 * 1000,
            });
            req.auth = { userId: refreshPayload.sub, role: refreshPayload.role };
            return next();
        }
        catch (_e) {
            return res.status(401).json({ error: "Unauthorized" });
        }
    }
}

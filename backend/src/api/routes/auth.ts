import crypto from "crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import passport from "passport";
import { z } from "zod";

import { prisma } from "../../db/prisma";
import { requireAuth } from "../../middleware/authJwt";
import type { JwtRole } from "../../services/tokenService";
import { signAccessToken, signRefreshToken } from "../../services/tokenService";

export const authRouter = Router();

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

function oauthCookieOptions() {
  // OAuth role cookie is only used server-side during callback.
  const secure = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/api/auth",
    maxAge: 10 * 60 * 1000,
  };
}

function issueTokens(res: any, userId: string, role: JwtRole, refreshJti: string, refreshToken: string) {
  const accessToken = signAccessToken({ sub: userId, role });
  res.cookie(accessCookieName, accessToken, {
    ...cookieOptions(),
    // 15m as per signAccessToken config.
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(refreshCookieName, refreshToken, {
    ...cookieOptions(),
    // 30d as per signRefreshToken config.
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

async function createSession(res: any, userId: string, role: JwtRole) {
  const refreshJti = crypto.randomUUID();
  const refreshToken = signRefreshToken({ sub: userId, role }, refreshJti);

  const refreshTokenHash = sha256(refreshToken);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await prisma.refreshToken.create({
    data: {
      userId,
      jti: refreshJti,
      tokenHash: refreshTokenHash,
      expiresAt,
    },
  });

  issueTokens(res, userId, role, refreshJti, refreshToken);
}

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ userId: req.auth?.userId, role: req.auth?.role });
});

const registerNgoSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),

  name: z.string().min(1).max(200),
  mission: z.string().min(1).max(2000),
  locationText: z.string().min(1).max(200),

  focusAreas: z.array(z.string().min(1).max(80)).min(1).max(10),
});

authRouter.post("/register/ngo", async (req, res, next) => {
  try {
    const body = registerNgoSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) return res.status(409).json({ error: "Email already in use" });

    const passwordHash = await bcrypt.hash(body.password, 12);

    // Create user + NGO profile first.
    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        role: "NGO",
        status: "ACTIVE",
        ngoProfile: {
          create: {
            name: body.name,
            mission: body.mission,
            locationText: body.locationText,
            verificationStatus: "APPROVED",
            verifiedAt: new Date(),
            transparencyScore: 0,
          },
        },
      },
      select: { id: true },
    });

    // Upsert and attach focus areas.
    const focusAreaIds = await Promise.all(
      body.focusAreas.map((name) =>
        prisma.focusArea.upsert({
          where: { name },
          create: { name },
          update: {},
          select: { id: true },
        })
      )
    );

    await prisma.ngoFocusArea.createMany({
      data: focusAreaIds.map((fa) => ({ ngoUserId: user.id, focusAreaId: fa.id })),
      skipDuplicates: true,
    });

    await createSession(res, user.id, "NGO");

    res.status(201).json({ ok: true, user: { id: user.id, role: "NGO" } });
  } catch (e) {
    next(e);
  }
});

const registerVolunteerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(72),

  bio: z.string().max(2000).optional(),
  locationText: z.string().max(200).optional(),

  availabilityType: z.enum(["OPEN", "LIMITED", "SPECIFIC_DATES"]).optional(),
  availabilityStart: z.string().datetime().optional(),
  availabilityEnd: z.string().datetime().optional(),

  impactLevel: z.string().max(50).optional(),

  skills: z.array(z.string().min(1).max(80)).min(1).max(25),
  interests: z.array(z.string().min(1).max(80)).min(1).max(25),
});

authRouter.post("/register/volunteer", async (req, res, next) => {
  try {
    const body = registerVolunteerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) return res.status(409).json({ error: "Email already in use" });

    const passwordHash = await bcrypt.hash(body.password, 12);

    const user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash,
        role: "VOLUNTEER",
        status: "ACTIVE",
        volunteerProfile: {
          create: {
            bio: body.bio,
            locationText: body.locationText,
            availabilityType: body.availabilityType ?? "OPEN",
            availabilityStart: body.availabilityStart ? new Date(body.availabilityStart) : null,
            availabilityEnd: body.availabilityEnd ? new Date(body.availabilityEnd) : null,
            impactLevel: body.impactLevel ?? null,
          },
        },
      },
      select: { id: true },
    });

    const skills = await Promise.all(
      body.skills.map((name) =>
        prisma.skill.upsert({
          where: { name },
          create: { name },
          update: {},
          select: { id: true },
        })
      )
    );
    const interests = await Promise.all(
      body.interests.map((name) =>
        prisma.interest.upsert({
          where: { name },
          create: { name },
          update: {},
          select: { id: true },
        })
      )
    );

    await prisma.userSkill.createMany({
      data: skills.map((s) => ({ userId: user.id, skillId: s.id })),
      skipDuplicates: true,
    });
    await prisma.userInterest.createMany({
      data: interests.map((i) => ({ userId: user.id, interestId: i.id })),
      skipDuplicates: true,
    });

    await createSession(res, user.id, "VOLUNTEER");

    res.status(201).json({ ok: true, user: { id: user.id, role: "VOLUNTEER" } });
  } catch (e) {
    next(e);
  }
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !user.passwordHash) return res.status(401).json({ error: "Invalid credentials" });
    if (user.status === "SUSPENDED") return res.status(403).json({ error: "Account suspended" });

    const ok = await bcrypt.compare(body.password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });

    const refreshJti = crypto.randomUUID();
    const refreshToken = signRefreshToken(
      { sub: user.id, role: user.role as JwtRole },
      refreshJti
    );

    const refreshTokenHash = sha256(refreshToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await prisma.refreshToken.create({
      data: {
        userId: user.id,
        jti: refreshJti,
        tokenHash: refreshTokenHash,
        expiresAt,
      },
    });

    issueTokens(res, user.id, user.role as JwtRole, refreshJti, refreshToken);
    res.json({ ok: true, user: { id: user.id, role: user.role } });
  } catch (e) {
    next(e);
  }
});

authRouter.post("/logout", requireAuth, async (req, res) => {
  // Best-effort revoke: if refresh token cookie exists and matches a DB row, revoke it.
  const refreshToken = req.cookies?.[refreshCookieName];
  if (typeof refreshToken === "string") {
    try {
      const decoded: any = jwtDecode(refreshToken);
      const jti = decoded?.jti;
      if (jti) await prisma.refreshToken.updateMany({ where: { jti }, data: { revokedAt: new Date() } });
    } catch {
      // ignore
    }
  }
  res.clearCookie(accessCookieName);
  res.clearCookie(refreshCookieName);
  res.status(200).json({ ok: true });
});

// Tiny helper: avoid importing jwt just for decoding in logout.
function jwtDecode(token: string) {
  const [h, p] = token.split(".");
  const payload = p ? Buffer.from(p, "base64url").toString("utf8") : "{}";
  return JSON.parse(payload);
}

// --- Google OAuth ---

authRouter.get("/google/start", (req, res, next) => {
  const roleParam = String(req.query.role ?? "");
  if (roleParam !== "NGO" && roleParam !== "VOLUNTEER") {
    return res.status(400).json({ error: "role must be NGO or VOLUNTEER" });
  }

  // Store chosen role for callback-time user/profile creation.
  res.cookie("oauthRole", roleParam, oauthCookieOptions());
  passport.authenticate("google", { scope: ["profile", "email"] })(req, res, next);
});

authRouter.get(
  "/google/callback",
  passport.authenticate("google", { session: false, failureRedirect: `${process.env.FRONTEND_URL ?? "http://localhost:3000"}/login` }),
  async (req, res, next) => {
    try {
      const googleUser = req.user as { id: string; role: JwtRole };
      if (!googleUser?.id || !googleUser.role) return res.status(401).json({ error: "OAuth failed" });

      const refreshJti = crypto.randomUUID();
      const refreshToken = signRefreshToken({ sub: googleUser.id, role: googleUser.role }, refreshJti);
      const refreshTokenHash = sha256(refreshToken);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      await prisma.refreshToken.create({
        data: {
          userId: googleUser.id,
          jti: refreshJti,
          tokenHash: refreshTokenHash,
          expiresAt,
        },
      });

      issueTokens(res, googleUser.id, googleUser.role, refreshJti, refreshToken);

      res.redirect(`${process.env.FRONTEND_URL ?? "http://localhost:3000"}/oauth/success`);
    } catch (e) {
      next(e);
    }
  }
);


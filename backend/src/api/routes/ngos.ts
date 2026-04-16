import crypto from "crypto";
import path from "path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";

import { prisma } from "../../db/prisma";
import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";
import { computeNgoTransparencyScore } from "../../utils/transparencyScore";

export const ngoRouter = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, path.join(process.cwd(), "uploads", "ngo-docs"));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || "";
      cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed =
      file.mimetype === "application/pdf" ||
      file.mimetype === "image/png" ||
      file.mimetype === "image/jpeg";
    if (!allowed) return cb(new Error("Unsupported file type"));
    return cb(null, true);
  },
});

const updateNgoSchema = z.object({
  name: z.string().min(1).max(200),
  mission: z.string().min(1).max(2000),
  locationText: z.string().min(1).max(200),
  focusAreas: z.array(z.string().min(1).max(80)).min(1).max(10),
});

ngoRouter.get("/me", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const profile = await prisma.ngoProfile.findUnique({
      where: { userId: ngoUserId },
      include: {
        focusAreas: { include: { focusArea: true } },
        documents: true,
      },
    });

    if (!profile) return res.status(404).json({ error: "Profile not found" });

    res.json({
      userId: profile.userId,
      name: profile.name,
      mission: profile.mission,
      locationText: profile.locationText,
      verificationStatus: profile.verificationStatus,
      verifiedAt: profile.verifiedAt,
      transparencyScore: profile.transparencyScore,
      focusAreas: profile.focusAreas.map((fa) => fa.focusArea.name),
      documents: profile.documents.map((d) => ({
        id: d.id,
        type: d.type,
        status: d.status,
        fileUrl: d.fileUrl,
        uploadedAt: d.uploadedAt,
      })),
    });
  } catch (e) {
    next(e);
  }
});

ngoRouter.get("/:id", async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const ngo = await prisma.ngoProfile.findUnique({
      where: { userId: id },
      include: { focusAreas: { include: { focusArea: true } } },
    });

    if (!ngo) return res.status(404).json({ error: "NGO not found" });

    res.json({
      ngoUserId: ngo.userId,
      name: ngo.name,
      mission: ngo.mission,
      locationText: ngo.locationText,
      transparencyScore: ngo.transparencyScore,
      verified: ngo.verificationStatus === "APPROVED",
      verifiedAt: ngo.verifiedAt,
      focusAreas: ngo.focusAreas.map((fa) => fa.focusArea.name),
    });
  } catch (e) {
    next(e);
  }
});

ngoRouter.put("/me", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const body = updateNgoSchema.parse(req.body);

    await prisma.$transaction(async (tx) => {
      await tx.ngoProfile.update({
        where: { userId: ngoUserId },
        data: {
          name: body.name,
          mission: body.mission,
          locationText: body.locationText,
        },
      });

      await tx.ngoFocusArea.deleteMany({ where: { ngoUserId } });

      const focusAreaIds = await Promise.all(
        body.focusAreas.map((name) =>
          tx.focusArea.upsert({
            where: { name },
            create: { name },
            update: {},
            select: { id: true },
          })
        )
      );

      await tx.ngoFocusArea.createMany({
        data: focusAreaIds.map((fa) => ({ ngoUserId, focusAreaId: fa.id })),
        skipDuplicates: true,
      });
    });

    const score = await computeNgoTransparencyScore(ngoUserId);
    await prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

const uploadDocumentSchema = z.object({
  type: z.enum(["REGISTRATION", "LICENSE", "CHARITY_REGISTRATION", "OTHER"]).optional(),
});

ngoRouter.post(
  "/me/documents",
  requireAuth,
  requireRole(["NGO"]),
  upload.single("file"),
  async (req, res, next) => {
    try {
      const ngoUserId = req.auth!.userId;
      if (!req.file) return res.status(400).json({ error: "file is required" });

      const body = uploadDocumentSchema.parse(req.body ?? {});
      const type = body.type ?? "OTHER";

      const fileUrl = `/uploads/ngo-docs/${req.file.filename}`;

      await prisma.ngoDocument.create({
        data: {
          ngoUserId,
          type,
          status: "PENDING",
          fileUrl,
        },
      });

      const score = await computeNgoTransparencyScore(ngoUserId);
      await prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });

      res.status(201).json({ ok: true, fileUrl });
    } catch (e) {
      next(e);
    }
  }
);


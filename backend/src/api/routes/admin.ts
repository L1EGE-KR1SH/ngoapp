import { Router } from "express";

import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";
import { prisma } from "../../db/prisma";
import { computeNgoTransparencyScore } from "../../utils/transparencyScore";

export const adminRouter = Router();

adminRouter.get("/ngo/verifications", requireAuth, requireRole(["ADMIN"]), async (_req, res, next) => {
  try {
    const ngos = await prisma.ngoProfile.findMany({
      where: { verificationStatus: "PENDING" },
      include: {
        documents: true,
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      ngos: ngos.map((n) => ({
        ngoUserId: n.userId,
        name: n.name,
        locationText: n.locationText,
        transparencyScore: n.transparencyScore,
        createdAt: n.createdAt,
        documents: n.documents.map((d) => ({
          id: d.id,
          type: d.type,
          status: d.status,
          fileUrl: d.fileUrl,
          uploadedAt: d.uploadedAt,
        })),
      })),
    });
  } catch (e) {
    next(e);
  }
});

adminRouter.post(
  "/ngo/verifications/:id/approve",
  requireAuth,
  requireRole(["ADMIN"]),
  async (req, res, next) => {
    try {
      const ngoUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

      await prisma.$transaction(async (tx) => {
        await tx.ngoDocument.updateMany({
          where: { ngoUserId },
          data: { status: "APPROVED" },
        });

        await tx.ngoProfile.update({
          where: { userId: ngoUserId },
          data: { verificationStatus: "APPROVED", verifiedAt: new Date() },
        });

        await tx.user.update({
          where: { id: ngoUserId },
          data: { status: "ACTIVE" },
        });

        await tx.adminActionLog.create({
          data: {
            adminUserId: req.auth!.userId,
            actionType: "NGO_VERIFICATION_APPROVED",
            entityType: "NGO_PROFILE",
            entityId: ngoUserId,
            metadata: { ngoUserId },
          },
        });
      });

      const score = await computeNgoTransparencyScore(ngoUserId);
      await prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });

      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  }
);

adminRouter.post(
  "/ngo/verifications/:id/reject",
  requireAuth,
  requireRole(["ADMIN"]),
  async (req, res, next) => {
    try {
      const ngoUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

      await prisma.$transaction(async (tx) => {
        await tx.ngoDocument.updateMany({
          where: { ngoUserId },
          data: { status: "REJECTED" },
        });

        await tx.ngoProfile.update({
          where: { userId: ngoUserId },
          data: { verificationStatus: "REJECTED", verifiedAt: null },
        });

        await tx.user.update({
          where: { id: ngoUserId },
          data: { status: "PENDING_VERIFICATION" },
        });

        await tx.adminActionLog.create({
          data: {
            adminUserId: req.auth!.userId,
            actionType: "NGO_VERIFICATION_REJECTED",
            entityType: "NGO_PROFILE",
            entityId: ngoUserId,
            metadata: { ngoUserId },
          },
        });
      });

      const score = await computeNgoTransparencyScore(ngoUserId);
      await prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });

      res.json({ ok: true });
    } catch (e) {
      next(e);
    }
  }
);


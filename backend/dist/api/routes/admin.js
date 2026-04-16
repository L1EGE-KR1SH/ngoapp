"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminRouter = void 0;
const express_1 = require("express");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
const prisma_1 = require("../../db/prisma");
const transparencyScore_1 = require("../../utils/transparencyScore");
exports.adminRouter = (0, express_1.Router)();
exports.adminRouter.get("/ngo/verifications", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["ADMIN"]), async (_req, res, next) => {
    try {
        const ngos = await prisma_1.prisma.ngoProfile.findMany({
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
    }
    catch (e) {
        next(e);
    }
});
exports.adminRouter.post("/ngo/verifications/:id/approve", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["ADMIN"]), async (req, res, next) => {
    try {
        const ngoUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        await prisma_1.prisma.$transaction(async (tx) => {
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
                    adminUserId: req.auth.userId,
                    actionType: "NGO_VERIFICATION_APPROVED",
                    entityType: "NGO_PROFILE",
                    entityId: ngoUserId,
                    metadata: { ngoUserId },
                },
            });
        });
        const score = await (0, transparencyScore_1.computeNgoTransparencyScore)(ngoUserId);
        await prisma_1.prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});
exports.adminRouter.post("/ngo/verifications/:id/reject", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["ADMIN"]), async (req, res, next) => {
    try {
        const ngoUserId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        await prisma_1.prisma.$transaction(async (tx) => {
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
                    adminUserId: req.auth.userId,
                    actionType: "NGO_VERIFICATION_REJECTED",
                    entityType: "NGO_PROFILE",
                    entityId: ngoUserId,
                    metadata: { ngoUserId },
                },
            });
        });
        const score = await (0, transparencyScore_1.computeNgoTransparencyScore)(ngoUserId);
        await prisma_1.prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});

"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ngoRouter = void 0;
const crypto_1 = __importDefault(require("crypto"));
const path_1 = __importDefault(require("path"));
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const zod_1 = require("zod");
const prisma_1 = require("../../db/prisma");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
const transparencyScore_1 = require("../../utils/transparencyScore");
exports.ngoRouter = (0, express_1.Router)();
const upload = (0, multer_1.default)({
    storage: multer_1.default.diskStorage({
        destination: (_req, _file, cb) => {
            cb(null, path_1.default.join(process.cwd(), "uploads", "ngo-docs"));
        },
        filename: (_req, file, cb) => {
            const ext = path_1.default.extname(file.originalname) || "";
            cb(null, `${Date.now()}-${crypto_1.default.randomUUID()}${ext}`);
        },
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const allowed = file.mimetype === "application/pdf" ||
            file.mimetype === "image/png" ||
            file.mimetype === "image/jpeg";
        if (!allowed)
            return cb(new Error("Unsupported file type"));
        return cb(null, true);
    },
});
const updateNgoSchema = zod_1.z.object({
    name: zod_1.z.string().min(1).max(200),
    mission: zod_1.z.string().min(1).max(2000),
    locationText: zod_1.z.string().min(1).max(200),
    focusAreas: zod_1.z.array(zod_1.z.string().min(1).max(80)).min(1).max(10),
});
exports.ngoRouter.get("/me", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const profile = await prisma_1.prisma.ngoProfile.findUnique({
            where: { userId: ngoUserId },
            include: {
                focusAreas: { include: { focusArea: true } },
                documents: true,
            },
        });
        if (!profile)
            return res.status(404).json({ error: "Profile not found" });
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
    }
    catch (e) {
        next(e);
    }
});
exports.ngoRouter.get("/:id", async (req, res, next) => {
    try {
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const ngo = await prisma_1.prisma.ngoProfile.findUnique({
            where: { userId: id },
            include: { focusAreas: { include: { focusArea: true } } },
        });
        if (!ngo)
            return res.status(404).json({ error: "NGO not found" });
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
    }
    catch (e) {
        next(e);
    }
});
exports.ngoRouter.put("/me", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const body = updateNgoSchema.parse(req.body);
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.ngoProfile.update({
                where: { userId: ngoUserId },
                data: {
                    name: body.name,
                    mission: body.mission,
                    locationText: body.locationText,
                },
            });
            await tx.ngoFocusArea.deleteMany({ where: { ngoUserId } });
            const focusAreaIds = await Promise.all(body.focusAreas.map((name) => tx.focusArea.upsert({
                where: { name },
                create: { name },
                update: {},
                select: { id: true },
            })));
            await tx.ngoFocusArea.createMany({
                data: focusAreaIds.map((fa) => ({ ngoUserId, focusAreaId: fa.id })),
                skipDuplicates: true,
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
const uploadDocumentSchema = zod_1.z.object({
    type: zod_1.z.enum(["REGISTRATION", "LICENSE", "CHARITY_REGISTRATION", "OTHER"]).optional(),
});
exports.ngoRouter.post("/me/documents", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), upload.single("file"), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        if (!req.file)
            return res.status(400).json({ error: "file is required" });
        const body = uploadDocumentSchema.parse(req.body ?? {});
        const type = body.type ?? "OTHER";
        const fileUrl = `/uploads/ngo-docs/${req.file.filename}`;
        await prisma_1.prisma.ngoDocument.create({
            data: {
                ngoUserId,
                type,
                status: "PENDING",
                fileUrl,
            },
        });
        const score = await (0, transparencyScore_1.computeNgoTransparencyScore)(ngoUserId);
        await prisma_1.prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });
        res.status(201).json({ ok: true, fileUrl });
    }
    catch (e) {
        next(e);
    }
});

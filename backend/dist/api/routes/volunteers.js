"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.volunteersRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
const prisma_1 = require("../../db/prisma");
exports.volunteersRouter = (0, express_1.Router)();
const updateVolunteerSchema = zod_1.z.object({
    bio: zod_1.z.string().max(2000).optional(),
    locationText: zod_1.z.string().max(200).optional(),
    availabilityType: zod_1.z.enum(["OPEN", "LIMITED", "SPECIFIC_DATES"]).optional(),
    availabilityStart: zod_1.z.string().datetime().nullable().optional(),
    availabilityEnd: zod_1.z.string().datetime().nullable().optional(),
    impactLevel: zod_1.z.string().max(50).optional(),
    skills: zod_1.z.array(zod_1.z.string().min(1).max(80)).max(25).optional(),
    interests: zod_1.z.array(zod_1.z.string().min(1).max(80)).max(25).optional(),
});
exports.volunteersRouter.get("/me", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const userId = req.auth.userId;
        const profile = await prisma_1.prisma.volunteerProfile.findUnique({
            where: { userId },
            include: {
                skills: { include: { skill: true } },
                interests: { include: { interest: true } },
            },
        });
        if (!profile)
            return res.status(404).json({ error: "Volunteer profile not found" });
        res.json({
            userId: profile.userId,
            bio: profile.bio,
            locationText: profile.locationText,
            availabilityType: profile.availabilityType,
            availabilityStart: profile.availabilityStart,
            availabilityEnd: profile.availabilityEnd,
            impactLevel: profile.impactLevel,
            skills: profile.skills.map((s) => s.skill.name),
            interests: profile.interests.map((i) => i.interest.name),
        });
    }
    catch (e) {
        next(e);
    }
});
exports.volunteersRouter.put("/me", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const userId = req.auth.userId;
        const body = updateVolunteerSchema.parse(req.body);
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.volunteerProfile.update({
                where: { userId },
                data: {
                    bio: body.bio ?? undefined,
                    locationText: body.locationText ?? undefined,
                    availabilityType: body.availabilityType ?? undefined,
                    availabilityStart: body.availabilityStart === undefined
                        ? undefined
                        : body.availabilityStart
                            ? new Date(body.availabilityStart)
                            : null,
                    availabilityEnd: body.availabilityEnd === undefined
                        ? undefined
                        : body.availabilityEnd
                            ? new Date(body.availabilityEnd)
                            : null,
                    impactLevel: body.impactLevel ?? undefined,
                },
            });
            if (body.skills) {
                await tx.userSkill.deleteMany({ where: { userId } });
                const skills = await Promise.all(body.skills.map((name) => tx.skill.upsert({
                    where: { name },
                    create: { name },
                    update: {},
                    select: { id: true },
                })));
                await tx.userSkill.createMany({
                    data: skills.map((s) => ({ userId, skillId: s.id })),
                    skipDuplicates: true,
                });
            }
            if (body.interests) {
                await tx.userInterest.deleteMany({ where: { userId } });
                const interests = await Promise.all(body.interests.map((name) => tx.interest.upsert({
                    where: { name },
                    create: { name },
                    update: {},
                    select: { id: true },
                })));
                await tx.userInterest.createMany({
                    data: interests.map((i) => ({ userId, interestId: i.id })),
                    skipDuplicates: true,
                });
            }
        });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});
exports.volunteersRouter.get("/applications", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const userId = req.auth.userId;
        const applications = await prisma_1.prisma.campaignApplication.findMany({
            where: { volunteerUserId: userId },
            orderBy: { appliedAt: "desc" },
            include: {
                campaign: {
                    include: {
                        ngo: true,
                    },
                },
            },
        });
        res.json({
            applications: applications.map((a) => ({
                campaignId: a.campaignId,
                title: a.campaign.title,
                locationText: a.campaign.locationText,
                ngoName: a.campaign.ngo.name,
                status: a.status,
                appliedAt: a.appliedAt,
                emergencyMode: a.campaign.emergencyMode,
            })),
        });
    }
    catch (e) {
        next(e);
    }
});
exports.volunteersRouter.get("/certificates", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const userId = req.auth.userId;
        const certificates = await prisma_1.prisma.certificate.findMany({
            where: { volunteerUserId: userId },
            orderBy: { issuedAt: "desc" },
            include: {
                ngo: true,
                campaign: true,
            },
        });
        const list = certificates.map((c) => ({
            certificateUniqueId: c.certificateUniqueId,
            issuedAt: c.issuedAt,
            ngoName: c.ngo.name,
            campaignTitle: c.campaign.title,
            downloadUrl: `/api/certificates/${c.certificateUniqueId}/download`,
            verifyUrl: `/api/certificates/${c.certificateUniqueId}/verify`,
        }));
        res.json({ certificates: list });
    }
    catch (e) {
        next(e);
    }
});

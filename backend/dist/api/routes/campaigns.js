"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.campaignsRouter = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const prisma_1 = require("../../db/prisma");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
exports.campaignsRouter = (0, express_1.Router)();
const createCampaignSchema = zod_1.z.object({
    title: zod_1.z.string().min(1).max(200),
    description: zod_1.z.string().min(1).max(4000),
    locationText: zod_1.z.string().min(1).max(200),
    durationDays: zod_1.z.number().int().min(1).max(365),
    volunteersRequired: zod_1.z.number().int().min(1).max(1000),
    emergencyMode: zod_1.z.boolean().optional().default(false),
    requiredSkills: zod_1.z.array(zod_1.z.string().min(1).max(80)).min(1).max(20),
});
const updateCampaignSchema = createCampaignSchema;
const applySchema = zod_1.z.object({
    volunteerNotes: zod_1.z.string().max(1000).optional(),
});
const selectVolunteerSchema = zod_1.z.object({
    volunteerUserId: zod_1.z.string().min(1),
});
const participationSchema = zod_1.z.object({
    volunteerUserId: zod_1.z.string().min(1),
    attendanceStatus: zod_1.z.enum(["INVITED", "ATTENDED", "COMPLETED", "ABSENT"]),
    contributionNotes: zod_1.z.string().max(2000).optional(),
    contributionAmount: zod_1.z.number().int().min(0).optional(),
});
exports.campaignsRouter.post("/", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const body = createCampaignSchema.parse(req.body);
        const ngoProfile = await prisma_1.prisma.ngoProfile.findUnique({ where: { userId: ngoUserId } });
        if (!ngoProfile)
            return res.status(404).json({ error: "NGO profile not found" });
        // MVP demo mode: skip NGO approval gating for now.
        const status = "PUBLISHED";
        const requiredSkills = body.requiredSkills;
        const created = await prisma_1.prisma.$transaction(async (tx) => {
            const campaign = await tx.campaign.create({
                data: {
                    ngoUserId,
                    title: body.title,
                    description: body.description,
                    locationText: body.locationText,
                    durationDays: body.durationDays,
                    volunteersRequired: body.volunteersRequired,
                    emergencyMode: body.emergencyMode ?? false,
                    status,
                },
                select: { id: true, status: true },
            });
            const skillRecords = await Promise.all(requiredSkills.map((name) => tx.skill.upsert({
                where: { name },
                create: { name },
                update: {},
                select: { id: true },
            })));
            await tx.campaignRequiredSkill.createMany({
                data: skillRecords.map((s) => ({ campaignId: campaign.id, skillId: s.id })),
                skipDuplicates: true,
            });
            return campaign;
        });
        res.status(201).json({ ok: true, campaign: created });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.get("/", async (req, res, next) => {
    try {
        const tab = String(req.query.tab ?? "");
        const status = "PUBLISHED";
        const campaigns = await prisma_1.prisma.campaign.findMany({
            where: { status, deletedAt: null },
            include: {
                ngo: true,
                requiredSkills: { include: { skill: true } },
                participations: false,
            },
            orderBy: [{ emergencyMode: "desc" }, { createdAt: "desc" }],
            take: 50,
        });
        // tab is reserved for future personalization; MVP returns emergency-aware feed.
        res.json({
            tab: tab || "campaigns",
            campaigns: campaigns.map((c) => ({
                id: c.id,
                title: c.title,
                description: c.description,
                locationText: c.locationText,
                durationDays: c.durationDays,
                volunteersRequired: c.volunteersRequired,
                emergencyMode: c.emergencyMode,
                createdAt: c.createdAt,
                ngo: { userId: c.ngo.userId, name: c.ngo.name },
                requiredSkills: c.requiredSkills.map((rs) => rs.skill.name),
            })),
        });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.get("/:id", async (req, res, next) => {
    try {
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const campaign = await prisma_1.prisma.campaign.findUnique({
            where: { id },
            include: {
                ngo: true,
                requiredSkills: { include: { skill: true } },
                applications: true,
            },
        });
        if (!campaign)
            return res.status(404).json({ error: "Campaign not found" });
        // Public read rules: only published campaigns.
        if (campaign.status !== "PUBLISHED" || campaign.deletedAt) {
            // Could allow owner viewing later; MVP keeps it simple.
            return res.status(404).json({ error: "Campaign not found" });
        }
        res.json({
            id: campaign.id,
            title: campaign.title,
            description: campaign.description,
            locationText: campaign.locationText,
            durationDays: campaign.durationDays,
            volunteersRequired: campaign.volunteersRequired,
            emergencyMode: campaign.emergencyMode,
            status: campaign.status,
            ngo: { userId: campaign.ngo.userId, name: campaign.ngo.name },
            requiredSkills: campaign.requiredSkills.map((rs) => rs.skill.name),
            applicantsCount: campaign.applications.length,
        });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.put("/:id", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const body = updateCampaignSchema.parse(req.body);
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id } });
        if (!campaign || campaign.ngoUserId !== ngoUserId)
            return res.status(404).json({ error: "Campaign not found" });
        await prisma_1.prisma.$transaction(async (tx) => {
            // MVP demo mode: skip NGO approval gating for now.
            const status = "PUBLISHED";
            await tx.campaign.update({
                where: { id },
                data: {
                    title: body.title,
                    description: body.description,
                    locationText: body.locationText,
                    durationDays: body.durationDays,
                    volunteersRequired: body.volunteersRequired,
                    emergencyMode: body.emergencyMode ?? false,
                    status,
                },
            });
            await tx.campaignRequiredSkill.deleteMany({ where: { campaignId: id } });
            const skillRecords = await Promise.all(body.requiredSkills.map((name) => tx.skill.upsert({
                where: { name },
                create: { name },
                update: {},
                select: { id: true },
            })));
            await tx.campaignRequiredSkill.createMany({
                data: skillRecords.map((s) => ({ campaignId: id, skillId: s.id })),
                skipDuplicates: true,
            });
        });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.delete("/:id", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id } });
        if (!campaign || campaign.ngoUserId !== ngoUserId)
            return res.status(404).json({ error: "Campaign not found" });
        await prisma_1.prisma.campaign.update({
            where: { id },
            data: { deletedAt: new Date(), status: "CLOSED" },
        });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.post("/:id/applications", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const volunteerUserId = req.auth.userId;
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const body = applySchema.parse(req.body);
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id } });
        if (!campaign || campaign.deletedAt || campaign.status !== "PUBLISHED") {
            return res.status(404).json({ error: "Campaign not available" });
        }
        // Create application (unique constraint: campaignId + volunteerUserId).
        await prisma_1.prisma.campaignApplication.create({
            data: {
                campaignId: id,
                volunteerUserId,
                status: "APPLIED",
                // volunteerNotes is reserved for Phase 2; MVP ignores it for DB.
            },
        }).catch((e) => {
            if (String(e?.code).includes("Unique")) {
                throw new Error("Already applied");
            }
            throw e;
        });
        res.status(201).json({ ok: true });
    }
    catch (e) {
        if (e?.message === "Already applied")
            return res.status(409).json({ error: "Already applied" });
        next(e);
    }
});
exports.campaignsRouter.get("/:id/applicants", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id } });
        if (!campaign || campaign.ngoUserId !== ngoUserId)
            return res.status(404).json({ error: "Campaign not found" });
        const apps = await prisma_1.prisma.campaignApplication.findMany({
            where: { campaignId: id },
            include: { volunteer: { include: { skills: { include: { skill: true } } } } },
            orderBy: { appliedAt: "desc" },
        });
        res.json({
            campaignId: id,
            volunteersRequired: campaign.volunteersRequired,
            applicants: apps.map((a) => ({
                volunteerUserId: a.volunteerUserId,
                status: a.status,
                appliedAt: a.appliedAt,
                bio: a.volunteer.bio,
                locationText: a.volunteer.locationText,
                skills: a.volunteer.skills.map((us) => us.skill.name),
            })),
        });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.post("/:id/select", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const campaignId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const body = selectVolunteerSchema.parse(req.body);
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id: campaignId } });
        if (!campaign || campaign.ngoUserId !== ngoUserId)
            return res.status(404).json({ error: "Campaign not found" });
        if (campaign.status !== "PUBLISHED")
            return res.status(400).json({ error: "Campaign not open" });
        const currentSelectedCount = await prisma_1.prisma.campaignApplication.count({
            where: { campaignId, status: "SELECTED" },
        });
        if (currentSelectedCount >= campaign.volunteersRequired) {
            return res.status(400).json({ error: "Volunteer slots are full" });
        }
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.campaignApplication.updateMany({
                where: { campaignId, volunteerUserId: body.volunteerUserId },
                data: { status: "SELECTED" },
            });
            await tx.participation.upsert({
                where: {
                    campaignId_volunteerUserId: { campaignId, volunteerUserId: body.volunteerUserId },
                },
                create: {
                    campaignId,
                    volunteerUserId: body.volunteerUserId,
                    attendanceStatus: "INVITED",
                },
                update: {
                    attendanceStatus: "INVITED",
                },
            });
        });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});
exports.campaignsRouter.post("/:id/participation", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const campaignId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const body = participationSchema.parse(req.body);
        const campaign = await prisma_1.prisma.campaign.findUnique({ where: { id: campaignId } });
        if (!campaign || campaign.ngoUserId !== ngoUserId)
            return res.status(404).json({ error: "Campaign not found" });
        await prisma_1.prisma.participation.update({
            where: {
                campaignId_volunteerUserId: { campaignId, volunteerUserId: body.volunteerUserId },
            },
            data: {
                attendanceStatus: body.attendanceStatus,
                contributionNotes: body.contributionNotes ?? null,
                contributionAmount: body.contributionAmount ?? null,
            },
        });
        res.json({ ok: true });
    }
    catch (e) {
        next(e);
    }
});

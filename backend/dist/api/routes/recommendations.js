"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.recommendationsRouter = void 0;
const express_1 = require("express");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
const prisma_1 = require("../../db/prisma");
const matchingScore_1 = require("../../utils/matchingScore");
exports.recommendationsRouter = (0, express_1.Router)();
exports.recommendationsRouter.get("/campaigns", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const volunteerUserId = req.auth.userId;
        const volunteer = await prisma_1.prisma.volunteerProfile.findUnique({
            where: { userId: volunteerUserId },
            include: {
                skills: { include: { skill: true } },
                interests: { include: { interest: true } },
            },
        });
        if (!volunteer)
            return res.status(404).json({ error: "Volunteer profile not found" });
        const volunteerSkills = volunteer.skills.map((s) => s.skill.name);
        const volunteerInterests = volunteer.interests.map((i) => i.interest.name);
        const availabilityMatch = volunteer.availabilityType === "OPEN" ||
            (volunteer.availabilityStart !== null && volunteer.availabilityEnd !== null);
        const campaigns = await prisma_1.prisma.campaign.findMany({
            where: { status: "PUBLISHED", deletedAt: null },
            include: {
                requiredSkills: { include: { skill: true } },
                ngo: { include: { focusAreas: { include: { focusArea: true } } } },
            },
            take: 200,
            orderBy: { createdAt: "desc" },
        });
        const scored = campaigns.map((c) => {
            const requiredSkills = c.requiredSkills.map((rs) => rs.skill.name);
            const ngoFocusAreas = c.ngo.focusAreas.map((fa) => fa.focusArea.name);
            const campaignLocationText = c.locationText;
            const { score, breakdown } = (0, matchingScore_1.scoreCampaignForVolunteer)({
                requiredSkills,
                volunteerSkills,
                ngoFocusAreas,
                volunteerInterests,
                volunteerLocationText: volunteer.locationText,
                campaignLocationText,
                availabilityMatch,
                emergencyMode: c.emergencyMode,
            });
            return {
                campaignId: c.id,
                score,
                scoreBreakdown: breakdown,
                title: c.title,
                description: c.description,
                locationText: c.locationText,
                durationDays: c.durationDays,
                volunteersRequired: c.volunteersRequired,
                emergencyMode: c.emergencyMode,
                ngo: { userId: c.ngo.userId, name: c.ngo.name, verified: c.ngo.verificationStatus === "APPROVED" },
                requiredSkills,
            };
        });
        scored.sort((a, b) => b.score - a.score);
        res.json({
            recommendations: scored.slice(0, 10),
        });
    }
    catch (e) {
        next(e);
    }
});
exports.recommendationsRouter.get("/ngos", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["VOLUNTEER"]), async (req, res, next) => {
    try {
        const volunteerUserId = req.auth.userId;
        const appInteractions = await prisma_1.prisma.campaignApplication.findMany({
            where: { volunteerUserId },
            include: { campaign: { select: { ngoUserId: true } } },
        });
        const participationInteractions = await prisma_1.prisma.participation.findMany({
            where: { volunteerUserId },
            include: { campaign: { select: { ngoUserId: true } } },
        });
        const counts = new Map();
        for (const row of [...appInteractions, ...participationInteractions]) {
            const ngoId = row.campaign?.ngoUserId;
            if (!ngoId)
                continue;
            counts.set(ngoId, (counts.get(ngoId) ?? 0) + 1);
        }
        const ngoIds = [...counts.keys()];
        const ngos = await prisma_1.prisma.ngoProfile.findMany({
            where: { userId: { in: ngoIds } },
            include: { focusAreas: { include: { focusArea: true } } },
        });
        const list = ngos
            .map((ngo) => ({
            ngoUserId: ngo.userId,
            name: ngo.name,
            locationText: ngo.locationText,
            transparencyScore: ngo.transparencyScore,
            verified: ngo.verificationStatus === "APPROVED",
            focusAreas: ngo.focusAreas.map((fa) => fa.focusArea.name),
            interactionCount: counts.get(ngo.userId) ?? 0,
        }))
            .sort((a, b) => b.interactionCount - a.interactionCount);
        res.json({ ngos: list.slice(0, 10) });
    }
    catch (e) {
        next(e);
    }
});

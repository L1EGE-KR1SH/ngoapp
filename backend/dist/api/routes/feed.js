"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.feedRouter = void 0;
const express_1 = require("express");
const authJwt_1 = require("../../middleware/authJwt");
const prisma_1 = require("../../db/prisma");
const matchingScore_1 = require("../../utils/matchingScore");
exports.feedRouter = (0, express_1.Router)();
exports.feedRouter.get("/", authJwt_1.requireAuth, async (req, res, next) => {
    try {
        const tab = String(req.query.tab ?? "campaigns");
        if (req.auth?.role === "VOLUNTEER" && (tab === "campaigns" || tab === "news" || tab === "ngos")) {
            const volunteerUserId = req.auth.userId;
            const volunteer = await prisma_1.prisma.volunteerProfile.findUnique({
                where: { userId: volunteerUserId },
                include: {
                    skills: { include: { skill: true } },
                    interests: { include: { interest: true } },
                },
            });
            const volunteerSkills = volunteer?.skills.map((s) => s.skill.name) ?? [];
            const volunteerInterests = volunteer?.interests.map((i) => i.interest.name) ?? [];
            const availabilityMatch = volunteer?.availabilityType === "OPEN" ||
                (volunteer?.availabilityStart !== null && volunteer?.availabilityEnd !== null);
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
                const { score } = (0, matchingScore_1.scoreCampaignForVolunteer)({
                    requiredSkills,
                    volunteerSkills,
                    ngoFocusAreas,
                    volunteerInterests,
                    volunteerLocationText: volunteer?.locationText ?? null,
                    campaignLocationText,
                    availabilityMatch: Boolean(availabilityMatch),
                    emergencyMode: c.emergencyMode,
                });
                return {
                    id: c.id,
                    title: c.title,
                    locationText: c.locationText,
                    emergencyMode: c.emergencyMode,
                    ngo: { userId: c.ngo.userId, name: c.ngo.name, verified: c.ngo.verificationStatus === "APPROVED" },
                    requiredSkills,
                    score,
                };
            });
            scored.sort((a, b) => b.score - a.score);
            const payload = {
                tab,
                campaigns: tab === "campaigns"
                    ? scored.slice(0, 10)
                    : [],
                ngos: tab === "ngos"
                    ? scored
                        .slice(0, 10)
                        .map((c) => c.ngo)
                        .filter((ngo, idx, arr) => arr.findIndex((x) => x.userId === ngo.userId) === idx)
                    : [],
                news: tab === "news"
                    ? await prisma_1.prisma.ngoProfile.findMany({
                        where: { verificationStatus: "APPROVED" },
                        orderBy: { updatedAt: "desc" },
                        take: 5,
                        select: {
                            userId: true,
                            name: true,
                            locationText: true,
                            transparencyScore: true,
                            verifiedAt: true,
                        },
                    })
                    : [],
            };
            // Prisma query above is async inside object; resolve it before sending.
            const resolvedNews = await payload.news;
            res.json({
                tab: payload.tab,
                campaigns: payload.campaigns,
                ngos: payload.ngos,
                news: tab === "news" ? resolvedNews : payload.news,
            });
            return;
        }
        // Fallback: minimal discovery for NGOs/admins.
        if (tab === "campaigns") {
            const campaigns = await prisma_1.prisma.campaign.findMany({
                where: { status: "PUBLISHED", deletedAt: null },
                orderBy: [{ emergencyMode: "desc" }, { createdAt: "desc" }],
                take: 10,
                include: { ngo: true, requiredSkills: { include: { skill: true } } },
            });
            return res.json({
                tab,
                campaigns: campaigns.map((c) => ({
                    id: c.id,
                    title: c.title,
                    locationText: c.locationText,
                    emergencyMode: c.emergencyMode,
                    ngo: { userId: c.ngo.userId, name: c.ngo.name, verified: c.ngo.verificationStatus === "APPROVED" },
                    requiredSkills: c.requiredSkills.map((rs) => rs.skill.name),
                })),
                ngos: [],
                news: [],
            });
        }
        return res.json({ tab, campaigns: [], ngos: [], news: [] });
    }
    catch (e) {
        next(e);
    }
});

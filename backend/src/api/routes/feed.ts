import { Router } from "express";
import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";
import { prisma } from "../../db/prisma";
import { scoreCampaignForVolunteer } from "../../utils/matchingScore";
import { buildDemoPosts } from "../../services/demoFeed";

export const feedRouter = Router();

feedRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    const tab = String(req.query.tab ?? "campaigns");
    const ngoProfiles = await prisma.ngoProfile.findMany({
      where: { verificationStatus: "APPROVED" },
      select: {
        userId: true,
        name: true,
        verificationStatus: true,
        transparencyScore: true,
        locationText: true,
      },
      orderBy: [{ transparencyScore: "desc" }, { updatedAt: "desc" }],
      take: 15,
    });
    const campaigns = await prisma.campaign.findMany({
      where: { status: "PUBLISHED", deletedAt: null, ngoUserId: { in: ngoProfiles.map((ngo) => ngo.userId) } },
      select: { id: true, ngoUserId: true, title: true, emergencyMode: true },
      orderBy: { createdAt: "desc" },
    });
    const campaignsByNgoId = campaigns.reduce((acc, campaign) => {
      const existing = acc.get(campaign.ngoUserId) ?? [];
      existing.push({ id: campaign.id, title: campaign.title });
      acc.set(campaign.ngoUserId, existing);
      return acc;
    }, new Map<string, Array<{ id: string; title: string }>>());
    const posts = buildDemoPosts(ngoProfiles, campaignsByNgoId);

    if (req.auth?.role === "VOLUNTEER" && (tab === "campaigns" || tab === "news" || tab === "ngos")) {
      const volunteerUserId = req.auth.userId;

      const volunteer = await prisma.volunteerProfile.findUnique({
        where: { userId: volunteerUserId },
        include: {
          skills: { include: { skill: true } },
          interests: { include: { interest: true } },
        },
      });

      const volunteerSkills = volunteer?.skills.map((s) => s.skill.name) ?? [];
      const volunteerInterests = volunteer?.interests.map((i) => i.interest.name) ?? [];

      const availabilityMatch =
        volunteer?.availabilityType === "OPEN" ||
        (volunteer?.availabilityStart !== null && volunteer?.availabilityEnd !== null);

      const campaigns = await prisma.campaign.findMany({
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

        const { score } = scoreCampaignForVolunteer({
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
        campaigns:
          tab === "campaigns"
            ? scored.slice(0, 10)
            : [],
        ngos:
          tab === "ngos"
            ? scored
                .slice(0, 10)
                .map((c) => c.ngo)
                .filter((ngo, idx, arr) => arr.findIndex((x) => x.userId === ngo.userId) === idx)
            : [],
        news:
          tab === "news"
            ? await prisma.ngoProfile.findMany({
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
        posts,
        trendingNgos: ngoProfiles.slice(0, 6).map((ngo) => ({
          ngoUserId: ngo.userId,
          name: ngo.name,
          category: "Community",
          followers: 1500 + Math.round(ngo.transparencyScore * 42),
          verified: true,
          isDemoData: true,
        })),
        urgentPetition: {
          title: "Emergency flood relief volunteer mobilization",
          signed: 6820,
          target: 9000,
          isDemoData: true,
        },
      });
      return;
    }

    // Fallback: minimal discovery for NGOs/admins.
    if (tab === "campaigns") {
      const campaigns = await prisma.campaign.findMany({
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
        posts,
        trendingNgos: ngoProfiles.slice(0, 6).map((ngo) => ({
          ngoUserId: ngo.userId,
          name: ngo.name,
          category: "Community",
          followers: 1500 + Math.round(ngo.transparencyScore * 42),
          verified: true,
          isDemoData: true,
        })),
        urgentPetition: {
          title: "Emergency flood relief volunteer mobilization",
          signed: 6820,
          target: 9000,
          isDemoData: true,
        },
      });
    }

    return res.json({
      tab,
      campaigns: [],
      ngos: [],
      news: [],
      posts,
      trendingNgos: ngoProfiles.slice(0, 6).map((ngo) => ({
        ngoUserId: ngo.userId,
        name: ngo.name,
        category: "Community",
        followers: 1500 + Math.round(ngo.transparencyScore * 42),
        verified: true,
        isDemoData: true,
      })),
      urgentPetition: {
        title: "Emergency flood relief volunteer mobilization",
        signed: 6820,
        target: 9000,
        isDemoData: true,
      },
    });
  } catch (e) {
    next(e);
  }
});


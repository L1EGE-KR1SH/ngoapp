import { Router } from "express";
import { z } from "zod";

import { prisma } from "../../db/prisma";
import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";

export const campaignsRouter = Router();

const createCampaignSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  locationText: z.string().min(1).max(200),

  durationDays: z.number().int().min(1).max(365),
  volunteersRequired: z.number().int().min(1).max(1000),
  emergencyMode: z.boolean().optional().default(false),

  requiredSkills: z.array(z.string().min(1).max(80)).min(1).max(20),
});

const updateCampaignSchema = createCampaignSchema;

const applySchema = z.object({
  volunteerNotes: z.string().max(1000).optional(),
});

const selectVolunteerSchema = z.object({
  volunteerUserId: z.string().min(1),
});

const participationSchema = z.object({
  volunteerUserId: z.string().min(1),
  attendanceStatus: z.enum(["INVITED", "ATTENDED", "COMPLETED", "ABSENT"]),
  contributionNotes: z.string().max(2000).optional(),
  contributionAmount: z.number().int().min(0).optional(),
});

campaignsRouter.post("/", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const body = createCampaignSchema.parse(req.body);

    const ngoProfile = await prisma.ngoProfile.findUnique({ where: { userId: ngoUserId } });
    if (!ngoProfile) return res.status(404).json({ error: "NGO profile not found" });

    // MVP demo mode: skip NGO approval gating for now.
    const status = "PUBLISHED";

    const requiredSkills = body.requiredSkills;

    const created = await prisma.$transaction(async (tx) => {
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

      const skillRecords = await Promise.all(
        requiredSkills.map((name) =>
          tx.skill.upsert({
            where: { name },
            create: { name },
            update: {},
            select: { id: true },
          })
        )
      );

      await tx.campaignRequiredSkill.createMany({
        data: skillRecords.map((s) => ({ campaignId: campaign.id, skillId: s.id })),
        skipDuplicates: true,
      });

      return campaign;
    });

    res.status(201).json({ ok: true, campaign: created });
  } catch (e) {
    next(e);
  }
});

campaignsRouter.get("/", async (req, res, next) => {
  try {
    const tab = String(req.query.tab ?? "");
    const status = "PUBLISHED";
    const campaigns = await prisma.campaign.findMany({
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
  } catch (e) {
    next(e);
  }
});

campaignsRouter.get("/:id", async (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        ngo: true,
        requiredSkills: { include: { skill: true } },
        applications: true,
      },
    });
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });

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
  } catch (e) {
    next(e);
  }
});

campaignsRouter.put("/:id", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = updateCampaignSchema.parse(req.body);

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign || campaign.ngoUserId !== ngoUserId) return res.status(404).json({ error: "Campaign not found" });

    await prisma.$transaction(async (tx) => {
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

      const skillRecords = await Promise.all(
        body.requiredSkills.map((name) =>
          tx.skill.upsert({
            where: { name },
            create: { name },
            update: {},
            select: { id: true },
          })
        )
      );

      await tx.campaignRequiredSkill.createMany({
        data: skillRecords.map((s) => ({ campaignId: id, skillId: s.id })),
        skipDuplicates: true,
      });
    });

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

campaignsRouter.delete("/:id", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign || campaign.ngoUserId !== ngoUserId) return res.status(404).json({ error: "Campaign not found" });

    await prisma.campaign.update({
      where: { id },
      data: { deletedAt: new Date(), status: "CLOSED" },
    });

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

campaignsRouter.post("/:id/applications", requireAuth, requireRole(["VOLUNTEER"]), async (req, res, next) => {
  try {
    const volunteerUserId = req.auth!.userId;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = applySchema.parse(req.body);

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign || campaign.deletedAt || campaign.status !== "PUBLISHED") {
      return res.status(404).json({ error: "Campaign not available" });
    }

    // Create application (unique constraint: campaignId + volunteerUserId).
    await prisma.campaignApplication.create({
      data: {
        campaignId: id,
        volunteerUserId,
        status: "APPLIED",
        // volunteerNotes is reserved for Phase 2; MVP ignores it for DB.
      },
    }).catch((e: any) => {
      if (String(e?.code).includes("Unique")) {
        throw new Error("Already applied");
      }
      throw e;
    });

    res.status(201).json({ ok: true });
  } catch (e: any) {
    if (e?.message === "Already applied") return res.status(409).json({ error: "Already applied" });
    next(e);
  }
});

campaignsRouter.get("/:id/applicants", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const campaign = await prisma.campaign.findUnique({ where: { id } });
    if (!campaign || campaign.ngoUserId !== ngoUserId) return res.status(404).json({ error: "Campaign not found" });

    const apps = await prisma.campaignApplication.findMany({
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
  } catch (e) {
    next(e);
  }
});

campaignsRouter.post("/:id/select", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const campaignId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = selectVolunteerSchema.parse(req.body);

    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.ngoUserId !== ngoUserId) return res.status(404).json({ error: "Campaign not found" });
    if (campaign.status !== "PUBLISHED") return res.status(400).json({ error: "Campaign not open" });

    const currentSelectedCount = await prisma.campaignApplication.count({
      where: { campaignId, status: "SELECTED" },
    });

    if (currentSelectedCount >= campaign.volunteersRequired) {
      return res.status(400).json({ error: "Volunteer slots are full" });
    }

    await prisma.$transaction(async (tx) => {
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
  } catch (e) {
    next(e);
  }
});

campaignsRouter.post("/:id/participation", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const campaignId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const body = participationSchema.parse(req.body);

    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.ngoUserId !== ngoUserId) return res.status(404).json({ error: "Campaign not found" });

    await prisma.participation.update({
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
  } catch (e) {
    next(e);
  }
});



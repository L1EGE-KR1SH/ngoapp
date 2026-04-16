import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";
import { prisma } from "../../db/prisma";

export const volunteersRouter = Router();

const updateVolunteerSchema = z.object({
  bio: z.string().max(2000).optional(),
  locationText: z.string().max(200).optional(),
  availabilityType: z.enum(["OPEN", "LIMITED", "SPECIFIC_DATES"]).optional(),
  availabilityStart: z.string().datetime().nullable().optional(),
  availabilityEnd: z.string().datetime().nullable().optional(),
  impactLevel: z.string().max(50).optional(),
  skills: z.array(z.string().min(1).max(80)).max(25).optional(),
  interests: z.array(z.string().min(1).max(80)).max(25).optional(),
});

volunteersRouter.get("/me", requireAuth, requireRole(["VOLUNTEER"]), async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const profile = await prisma.volunteerProfile.findUnique({
      where: { userId },
      include: {
        skills: { include: { skill: true } },
        interests: { include: { interest: true } },
      },
    });
    if (!profile) return res.status(404).json({ error: "Volunteer profile not found" });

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
  } catch (e) {
    next(e);
  }
});

volunteersRouter.put("/me", requireAuth, requireRole(["VOLUNTEER"]), async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const body = updateVolunteerSchema.parse(req.body);

    await prisma.$transaction(async (tx) => {
      await tx.volunteerProfile.update({
        where: { userId },
        data: {
          bio: body.bio ?? undefined,
          locationText: body.locationText ?? undefined,
          availabilityType: body.availabilityType ?? undefined,
          availabilityStart:
            body.availabilityStart === undefined
              ? undefined
              : body.availabilityStart
                ? new Date(body.availabilityStart)
                : null,
          availabilityEnd:
            body.availabilityEnd === undefined
              ? undefined
              : body.availabilityEnd
                ? new Date(body.availabilityEnd)
                : null,
          impactLevel: body.impactLevel ?? undefined,
        },
      });

      if (body.skills) {
        await tx.userSkill.deleteMany({ where: { userId } });
        const skills = await Promise.all(
          body.skills.map((name) =>
            tx.skill.upsert({
              where: { name },
              create: { name },
              update: {},
              select: { id: true },
            })
          )
        );
        await tx.userSkill.createMany({
          data: skills.map((s) => ({ userId, skillId: s.id })),
          skipDuplicates: true,
        });
      }

      if (body.interests) {
        await tx.userInterest.deleteMany({ where: { userId } });
        const interests = await Promise.all(
          body.interests.map((name) =>
            tx.interest.upsert({
              where: { name },
              create: { name },
              update: {},
              select: { id: true },
            })
          )
        );
        await tx.userInterest.createMany({
          data: interests.map((i) => ({ userId, interestId: i.id })),
          skipDuplicates: true,
        });
      }
    });

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

volunteersRouter.get("/applications", requireAuth, requireRole(["VOLUNTEER"]), async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const applications = await prisma.campaignApplication.findMany({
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
  } catch (e) {
    next(e);
  }
});

volunteersRouter.get("/certificates", requireAuth, requireRole(["VOLUNTEER"]), async (req, res, next) => {
  try {
    const userId = req.auth!.userId;

    const certificates = await prisma.certificate.findMany({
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
  } catch (e) {
    next(e);
  }
});


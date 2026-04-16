import bcrypt from "bcryptjs";

import { prisma } from "../src/db/prisma";
import { computeNgoTransparencyScore } from "../src/utils/transparencyScore";

const DEMO_PASSWORD = "DemoPass!123";

const cities = ["Seoul", "Busan", "Incheon", "Daegu", "Daejeon", "Gwangju"];

const focusAreas = ["Education", "Health", "Environment", "Human Rights", "Food Security"] as const;
const skills = [
  "Translation",
  "Web Design",
  "Event Planning",
  "Community Outreach",
  "Data Analysis",
  "Graphic Design",
  "Teaching",
  "First Aid",
] as const;
const interests = ["Education", "Health", "Environment", "Human Rights", "Food Security"] as const;

function pick<T>(arr: readonly T[], idx: number) {
  return arr[((idx % arr.length) + arr.length) % arr.length];
}

async function main() {
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 12);

  // Reset demo data for repeatable local runs.
  await prisma.user.deleteMany({ where: { isDemoMode: true } });

  // Admin account (to approve NGO verifications).
  await prisma.user.create({
    data: {
      email: "admin@demo.ngoapp.local",
      passwordHash,
      role: "ADMIN",
      status: "ACTIVE",
      isDemoMode: true,
    },
  });

  // Taxonomy
  await prisma.focusArea.createMany({
    data: focusAreas.map((name) => ({ name, isDemoMode: true })),
    skipDuplicates: true,
  });
  await prisma.skill.createMany({
    data: skills.map((name) => ({ name, isDemoMode: true })),
    skipDuplicates: true,
  });
  await prisma.interest.createMany({
    data: interests.map((name) => ({ name, isDemoMode: true })),
    skipDuplicates: true,
  });

  const focusAreaByName = new Map(
    (await prisma.focusArea.findMany({ where: { isDemoMode: true } })).map((f) => [f.name, f])
  );
  const skillByName = new Map(
    (await prisma.skill.findMany({ where: { isDemoMode: true } })).map((s) => [s.name, s])
  );
  const interestByName = new Map(
    (await prisma.interest.findMany({ where: { isDemoMode: true } })).map((i) => [i.name, i])
  );

  // NGOs
  const ngoCount = 15;
  // MVP demo mode: approve all NGOs so synthetic campaigns are visible immediately.
  const ngoApprovedCount = ngoCount;
  const ngoUserIds: string[] = [];
  for (let ngoIdx = 0; ngoIdx < ngoCount; ngoIdx++) {
    const ngoNumber = ngoIdx + 1;
    const approved = ngoIdx < ngoApprovedCount;
    const email = `ngo${ngoNumber}@demo.ngoapp.local`;

    const f1 = pick(focusAreas, ngoIdx * 2);
    const f2 = pick(focusAreas, ngoIdx * 2 + 1);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: "NGO",
        status: approved ? "ACTIVE" : "PENDING_VERIFICATION",
        isDemoMode: true,
        ngoProfile: {
          create: {
            name: `NGO ${ngoNumber} (Demo Mode)`,
            mission: `We work on ${f1.toLowerCase()} and ${f2.toLowerCase()} with measurable community outcomes.`,
            locationText: pick(cities, ngoIdx),
            verificationStatus: approved ? "APPROVED" : "PENDING",
            verifiedAt: approved ? new Date() : null,
            transparencyScore: 0,
            isDemoMode: true,
          },
        },
      },
      select: { id: true },
    });

    ngoUserIds.push(user.id);

    const focusA = [focusAreaByName.get(f1)!, focusAreaByName.get(f2)!];
    await prisma.ngoFocusArea.createMany({
      data: focusA.map((fa) => ({ ngoUserId: user.id, focusAreaId: fa.id })),
      skipDuplicates: true,
    });
  }

  // Volunteers
  const volunteerCount = 20;
  const volunteerEmails: string[] = [];
  for (let vIdx = 0; vIdx < volunteerCount; vIdx++) {
    const volNumber = vIdx + 1;
    const email = `vol${volNumber}@demo.ngoapp.local`;
    volunteerEmails.push(email);

    const s1 = pick(skills, vIdx * 2);
    const s2 = pick(skills, vIdx * 2 + 1);
    const s3 = pick(skills, vIdx * 2 + 3);

    const i1 = pick(focusAreas, vIdx * 2);
    const i2 = pick(interests, vIdx + 1);

    const availabilityType = vIdx % 6 === 0 ? "SPECIFIC_DATES" : "OPEN";
    const now = Date.now();
    const availabilityStart =
      availabilityType === "SPECIFIC_DATES" ? new Date(now + 5 * 24 * 60 * 60 * 1000) : null;
    const availabilityEnd =
      availabilityType === "SPECIFIC_DATES" ? new Date(now + 20 * 24 * 60 * 60 * 1000) : null;

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: "VOLUNTEER",
        status: "ACTIVE",
        isDemoMode: true,
        volunteerProfile: {
          create: {
            bio: `Volunteer ${volNumber} interested in community impact.`,
            locationText: pick(cities, vIdx + 1),
            availabilityType,
            availabilityStart,
            availabilityEnd,
            impactLevel: vIdx % 2 === 0 ? "Beginner" : "Core Contributor",
            isDemoMode: true,
          },
        },
      },
      select: { id: true },
    });

    const volunteerSkills = [skillByName.get(s1)!, skillByName.get(s2)!, skillByName.get(s3)!];
    const volunteerInterests = [interestByName.get(i1)!, interestByName.get(i2)!].filter(Boolean);

    await prisma.userSkill.createMany({
      data: volunteerSkills.map((sk) => ({ userId: user.id, skillId: sk.id })),
      skipDuplicates: true,
    });
    await prisma.userInterest.createMany({
      data: volunteerInterests.map((it) => ({ userId: user.id, interestId: it.id })),
      skipDuplicates: true,
    });
  }

  // Campaigns + applications + participation (no fake chats/likes).
  const totalCampaignsPerNgo = 3;
  let campaignGlobalIdx = 0;

  const volunteerUsers = await prisma.user.findMany({
    where: { isDemoMode: true, role: "VOLUNTEER" },
    select: { id: true, email: true },
  });
  const volunteerUserIdByIndex = volunteerUsers.sort((a, b) => a.email.localeCompare(b.email)).map((u) => u.id);

  for (let ngoIdx = 0; ngoIdx < ngoCount; ngoIdx++) {
    const ngoNumber = ngoIdx + 1;
    const ngoUserId = ngoUserIds[ngoIdx];
    const ngoApproved = ngoIdx < ngoApprovedCount;

    for (let m = 1; m <= totalCampaignsPerNgo; m++) {
      campaignGlobalIdx++;

      const title = `NGO${ngoNumber}_Campaign_${m}_Demo Mode`;
      const required1 = pick(skills, ngoIdx + m);
      const required2 = pick(skills, ngoIdx + m + 2);
      const required3 = pick(skills, ngoIdx + m + 5);

      const requiredSkillNames = [required1, required2, required3].slice(0, m === 3 ? 3 : 2);

      const status = "PUBLISHED";
      const emergencyMode = m === 3 && ngoIdx % 5 === 0;

      const campaign = await prisma.campaign.create({
        data: {
          ngoUserId,
          title,
          description: `Campaign ${m} by NGO ${ngoNumber}. Focus: ${required1}, ${required2}. (Demo Mode)`,
          locationText: pick(cities, ngoIdx + m),
          durationDays: 20 + m * 5,
          volunteersRequired: 8 + m * 4,
          emergencyMode,
          status,
          isDemoMode: true,
        },
        select: { id: true, status: true },
      });

      const requiredSkillRecords = requiredSkillNames.map((name) => skillByName.get(name)!).filter(Boolean);
      await prisma.campaignRequiredSkill.createMany({
        data: requiredSkillRecords.map((sk) => ({ campaignId: campaign.id, skillId: sk.id })),
        skipDuplicates: true,
      });

      // Applications: one selected + one applied per campaign.
      const selectedVolunteerIdx = (campaignGlobalIdx * 2) % volunteerCount;
      const appliedVolunteerIdx = (campaignGlobalIdx * 2 + 1) % volunteerCount;
      const selectedVolunteerUserId = volunteerUserIdByIndex[selectedVolunteerIdx];
      const appliedVolunteerUserId = volunteerUserIdByIndex[appliedVolunteerIdx];

      // Selected volunteer participation for transparency (and later certificate readiness).
      const selectedAttendanceStatus = campaignGlobalIdx % 3 === 0 ? "ATTENDED" : "COMPLETED";

      await prisma.campaignApplication.createMany({
        data: [
          {
            campaignId: campaign.id,
            volunteerUserId: selectedVolunteerUserId,
            status: "SELECTED",
            isDemoMode: true,
          },
          {
            campaignId: campaign.id,
            volunteerUserId: appliedVolunteerUserId,
            status: "APPLIED",
            isDemoMode: true,
          },
        ],
        skipDuplicates: true,
      });

      await prisma.participation.create({
        data: {
          campaignId: campaign.id,
          volunteerUserId: selectedVolunteerUserId,
          attendanceStatus: selectedAttendanceStatus,
          contributionNotes: `Completed participation for ${title}. (Demo Mode)`,
          contributionAmount: 1,
          isDemoMode: true,
        },
      });
    }
  }

  // Compute & persist transparency score.
  for (const ngoUserId of ngoUserIds) {
    const score = await computeNgoTransparencyScore(ngoUserId);
    await prisma.ngoProfile.update({ where: { userId: ngoUserId }, data: { transparencyScore: score } });
  }
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });


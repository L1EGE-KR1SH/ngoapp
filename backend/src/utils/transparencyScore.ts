import { prisma } from "../db/prisma";

export async function computeNgoTransparencyScore(ngoUserId: string) {
  const [profile, focusCount, docsCount, publishedCampaignCount, engagementCount] = await Promise.all([
    prisma.ngoProfile.findUnique({ where: { userId: ngoUserId } }),
    prisma.ngoFocusArea.count({ where: { ngoUserId } }),
    prisma.ngoDocument.count({ where: { ngoUserId } }),
    prisma.campaign.count({ where: { ngoUserId, status: "PUBLISHED" } }),
    prisma.participation.count({
      where: {
        campaign: { ngoUserId },
        attendanceStatus: { in: ["ATTENDED", "COMPLETED"] },
      },
    }),
  ]);

  if (!profile) return 0;

  // Completeness out of 70.
  let completeness = 0;
  const nameOk = profile.name.trim().length > 1;
  const missionOk = profile.mission.trim().length > 30;
  const locationOk = profile.locationText.trim().length > 1;
  const focusOk = focusCount > 0;
  const docsOk = docsCount > 0;
  const verifiedOk = profile.verificationStatus === "APPROVED";

  if (nameOk) completeness += 15;
  if (missionOk) completeness += 25;
  if (locationOk) completeness += 10;
  if (focusOk) completeness += 10;
  if (docsOk) completeness += 10;
  if (verifiedOk) completeness += 0; // Badge shown separately; keep transparency score stable.

  // Activity out of 30.
  let activity = 0;
  activity += Math.min(12, publishedCampaignCount * 3);
  activity += Math.min(18, engagementCount); // 1 point per engaged participation (capped)

  const score = Math.max(0, Math.min(100, completeness + activity));
  return score;
}


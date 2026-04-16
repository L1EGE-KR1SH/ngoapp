export type ScoreBreakdown = {
  skillsOverlap: number;
  interestsOverlap: number;
  locationMatch: boolean;
  availabilityMatch: boolean;
  emergencyBoost: number;
};

export function scoreCampaignForVolunteer(params: {
  requiredSkills: string[];
  volunteerSkills: string[];
  ngoFocusAreas: string[];
  volunteerInterests: string[];
  volunteerLocationText?: string | null;
  campaignLocationText: string;
  availabilityMatch: boolean;
  emergencyMode: boolean;
}) {
  const requiredSkillSet = new Set(params.requiredSkills.map((s) => s.toLowerCase()));
  const volunteerSkillSet = new Set(params.volunteerSkills.map((s) => s.toLowerCase()));
  const skillsOverlap = [...requiredSkillSet].filter((s) => volunteerSkillSet.has(s)).length;

  const focusSet = new Set(params.ngoFocusAreas.map((s) => s.toLowerCase()));
  const interestSet = new Set(params.volunteerInterests.map((s) => s.toLowerCase()));
  const interestsOverlap = [...focusSet].filter((s) => interestSet.has(s)).length;

  const locationMatch = (() => {
    const v = (params.volunteerLocationText ?? "").trim().toLowerCase();
    const c = (params.campaignLocationText ?? "").trim().toLowerCase();
    if (!v || !c) return false;
    if (v === c) return true;
    return c.includes(v) || v.includes(c);
  })();

  const availabilityMatch = params.availabilityMatch;
  const emergencyBoost = params.emergencyMode ? 5 : 0;

  // Explainable, bounded scoring. MVP aims for determinism + reasonable relevance.
  const skillsScore = Math.min(12, skillsOverlap * 3);
  const interestsScore = Math.min(12, interestsOverlap * 3);
  const locationScore = locationMatch ? 7 : 0;
  const availabilityScore = availabilityMatch ? 4 : 0;

  const score = skillsScore + interestsScore + locationScore + availabilityScore + emergencyBoost;

  const breakdown: ScoreBreakdown = {
    skillsOverlap,
    interestsOverlap,
    locationMatch,
    availabilityMatch,
    emergencyBoost,
  };

  return { score, breakdown };
}


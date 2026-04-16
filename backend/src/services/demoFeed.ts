type FeedPostTag = "Campaign" | "Impact" | "Announcement";

export type FeedPost = {
  id: string;
  ngoUserId: string;
  ngoName: string;
  verified: boolean;
  tag: FeedPostTag;
  timestamp: string;
  content: string;
  likes: number;
  comments: number;
  shares: number;
  ctaLabel: "Donate" | "Participate";
  ctaHref: string;
  isDemoData: boolean;
};

export function buildDemoPosts(
  ngos: Array<{ userId: string; name: string; verificationStatus: string }>,
  campaignsByNgoId: Map<string, Array<{ id: string; title: string }>>
) {
  const posts: FeedPost[] = [];
  const fallbackMessages = [
    "Launching a volunteer training cohort for local community leaders.",
    "Delivering monthly support kits with transparent impact tracking.",
    "Partnering with civic groups to improve service reach this quarter.",
    "Publishing our outcomes dashboard with verified field updates.",
    "Mobilizing weekend participation drives for neighborhood projects.",
  ];

  for (let i = 0; i < ngos.length; i++) {
    const ngo = ngos[i];
    const campaigns = campaignsByNgoId.get(ngo.userId) ?? [];
    const postCount = 3 + (i % 3); // 3-5 posts per NGO

    for (let p = 0; p < postCount; p++) {
      const campaign = campaigns[p % Math.max(campaigns.length, 1)];
      const tag: FeedPostTag = p % 3 === 0 ? "Campaign" : p % 3 === 1 ? "Impact" : "Announcement";
      const ctaLabel = tag === "Impact" ? "Donate" : "Participate";
      const daysAgo = i + p + 1;
      const baseText =
        campaign?.title && tag === "Campaign"
          ? `Join "${campaign.title}" to support field execution and measurable outcomes.`
          : fallbackMessages[(i + p) % fallbackMessages.length];

      posts.push({
        id: `demo-post-${ngo.userId}-${p}`,
        ngoUserId: ngo.userId,
        ngoName: ngo.name,
        verified: ngo.verificationStatus === "APPROVED",
        tag,
        timestamp: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
        content: `${baseText} Demo Data.`,
        likes: 24 + ((i + 1) * (p + 2)) % 140,
        comments: 4 + ((i + p) % 18),
        shares: 2 + ((i * 3 + p) % 11),
        ctaLabel,
        ctaHref: campaign?.id ? `/campaigns/${campaign.id}` : "/feed",
        isDemoData: true,
      });
    }
  }

  return posts.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
}

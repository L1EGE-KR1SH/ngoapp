"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerGoogleOAuth = registerGoogleOAuth;
const passport_1 = __importDefault(require("passport"));
const passport_google_oauth20_1 = require("passport-google-oauth20");
const prisma_1 = require("../db/prisma");
function registerGoogleOAuth() {
    const clientID = process.env.GOOGLE_CLIENT_ID ?? "";
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
    const callbackURL = process.env.GOOGLE_CALLBACK_URL ?? "http://localhost:4000/api/auth/google/callback";
    if (!clientID || !clientSecret) {
        // Fail fast at runtime when the OAuth endpoints are hit.
        // eslint-disable-next-line no-console
        console.warn("Google OAuth is not configured (missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET).");
        return;
    }
    passport_1.default.use(new passport_google_oauth20_1.Strategy({
        clientID,
        clientSecret,
        callbackURL,
        passReqToCallback: true,
    }, async (req, _accessToken, _refreshToken, profile, done) => {
        try {
            const roleCookie = (req.cookies?.oauthRole ?? "");
            const role = roleCookie === "NGO" ? "NGO" : "VOLUNTEER";
            const email = profile.emails?.[0]?.value;
            if (!email)
                return done(new Error("Google profile has no email"));
            const providerAccountId = profile.id;
            const existingAccount = await prisma_1.prisma.authAccount.findUnique({
                where: {
                    provider_providerAccountId: {
                        provider: "GOOGLE",
                        providerAccountId,
                    },
                },
                include: { user: true },
            });
            const existingUser = await prisma_1.prisma.user.findUnique({ where: { email } });
            let user = existingAccount?.user ?? existingUser;
            if (!user) {
                user = await prisma_1.prisma.user.create({
                    data: {
                        email,
                        // Google-only account: password is unset.
                        passwordHash: null,
                        role,
                        status: "ACTIVE",
                        ngoProfile: role === "NGO"
                            ? {
                                create: {
                                    name: profile.displayName ?? "New NGO",
                                    mission: "Tell us your mission",
                                    locationText: "Unknown",
                                    verificationStatus: "APPROVED",
                                    verifiedAt: new Date(),
                                    transparencyScore: 0,
                                },
                            }
                            : undefined,
                        volunteerProfile: role === "VOLUNTEER"
                            ? {
                                create: {
                                    bio: null,
                                    locationText: null,
                                    availabilityType: "OPEN",
                                    availabilityStart: null,
                                    availabilityEnd: null,
                                    impactLevel: null,
                                },
                            }
                            : undefined,
                    },
                });
            }
            await prisma_1.prisma.authAccount.upsert({
                where: {
                    provider_providerAccountId: {
                        provider: "GOOGLE",
                        providerAccountId,
                    },
                },
                create: {
                    userId: user.id,
                    provider: "GOOGLE",
                    providerAccountId,
                },
                update: {
                    userId: user.id,
                },
            });
            return done(null, { id: user.id, role: user.role });
        }
        catch (e) {
            return done(e);
        }
    }));
}

import jwt from "jsonwebtoken";

export type JwtRole = "ADMIN" | "NGO" | "VOLUNTEER";

const accessSecret = process.env.ACCESS_TOKEN_SECRET ?? "dev-access-secret-change-me";
const refreshSecret = process.env.REFRESH_TOKEN_SECRET ?? "dev-refresh-secret-change-me";

export type AccessTokenPayload = {
  sub: string; // user id
  role: JwtRole;
};

export function signAccessToken(payload: AccessTokenPayload) {
  return jwt.sign(payload, accessSecret, { expiresIn: "15m" });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, accessSecret) as AccessTokenPayload;
}

export type RefreshTokenPayload = AccessTokenPayload & {
  jti: string; // token id
};

export function signRefreshToken(payload: AccessTokenPayload, jti: string) {
  const refreshPayload: RefreshTokenPayload = { ...payload, jti };
  return jwt.sign(refreshPayload, refreshSecret, { expiresIn: "30d" });
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, refreshSecret) as RefreshTokenPayload;
}


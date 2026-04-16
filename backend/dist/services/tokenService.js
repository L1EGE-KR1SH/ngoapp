"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.signAccessToken = signAccessToken;
exports.verifyAccessToken = verifyAccessToken;
exports.signRefreshToken = signRefreshToken;
exports.verifyRefreshToken = verifyRefreshToken;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const accessSecret = process.env.ACCESS_TOKEN_SECRET ?? "dev-access-secret-change-me";
const refreshSecret = process.env.REFRESH_TOKEN_SECRET ?? "dev-refresh-secret-change-me";
function signAccessToken(payload) {
    return jsonwebtoken_1.default.sign(payload, accessSecret, { expiresIn: "15m" });
}
function verifyAccessToken(token) {
    return jsonwebtoken_1.default.verify(token, accessSecret);
}
function signRefreshToken(payload, jti) {
    const refreshPayload = { ...payload, jti };
    return jsonwebtoken_1.default.sign(refreshPayload, refreshSecret, { expiresIn: "30d" });
}
function verifyRefreshToken(token) {
    return jsonwebtoken_1.default.verify(token, refreshSecret);
}

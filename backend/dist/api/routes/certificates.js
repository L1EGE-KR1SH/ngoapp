"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.certificatesRouter = void 0;
const crypto_1 = __importDefault(require("crypto"));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const express_1 = require("express");
const zod_1 = require("zod");
const pdfkit_1 = __importDefault(require("pdfkit"));
const prisma_1 = require("../../db/prisma");
const authJwt_1 = require("../../middleware/authJwt");
const rbac_1 = require("../../middleware/rbac");
exports.certificatesRouter = (0, express_1.Router)();
const signatureSecret = process.env.CERTIFICATE_SIGNATURE_SECRET ?? "dev-certificate-signature-secret";
function sha256(value) {
    return crypto_1.default.createHash("sha256").update(value).digest("hex");
}
function buildVerifiablePayload(params) {
    // Keep field order stable for deterministic hashing.
    const payload = {
        certificateUniqueId: params.certificateUniqueId,
        volunteerUserId: params.volunteerUserId,
        ngoUserId: params.ngoUserId,
        campaignId: params.campaignId,
        issuedAt: params.issuedAt.toISOString(),
    };
    return JSON.stringify(payload);
}
function computePayloadHashAndSignature(payloadJson) {
    const payloadHash = sha256(payloadJson);
    const signature = crypto_1.default.createHmac("sha256", signatureSecret).update(payloadHash).digest("hex");
    return { payloadHash, signature };
}
async function generateUniqueCertificateId() {
    for (let i = 0; i < 10; i++) {
        const candidate = `CERT-${crypto_1.default.randomBytes(6).toString("hex").toUpperCase()}`;
        const existing = await prisma_1.prisma.certificate.findUnique({ where: { certificateUniqueId: candidate } });
        if (!existing)
            return candidate;
    }
    throw new Error("Failed to generate unique certificate id");
}
function generatePdfBuffer(doc) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        doc.on("data", (d) => chunks.push(d));
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
        doc.end();
    });
}
async function writeCertificatePdf(params) {
    const uploadsDir = path_1.default.join(process.cwd(), "uploads", "certificates");
    fs_1.default.mkdirSync(uploadsDir, { recursive: true });
    const filename = `${params.certificateUniqueId}.pdf`;
    const filePath = path_1.default.join(uploadsDir, filename);
    const verifyUrl = `${process.env.FRONTEND_URL ?? "http://localhost:3000"}/certificates/${params.certificateUniqueId}/verify`;
    const doc = new pdfkit_1.default({ size: "A4", margin: 50 });
    const stream = fs_1.default.createWriteStream(filePath);
    doc.pipe(stream);
    doc.font("Helvetica-Bold").fontSize(22).text("NGO Volunteer Certificate", { align: "center" });
    doc.moveDown(1.5);
    doc.font("Helvetica").fontSize(12).text(`Certificate ID: ${params.certificateUniqueId}`, { align: "center" });
    doc.moveDown(0.5);
    doc.text(`Issued: ${params.issuedAt.toDateString()}`, { align: "center" });
    doc.moveDown(2);
    doc.fontSize(14).font("Helvetica-Bold").text("Awarded To");
    doc.moveDown(0.2);
    doc.fontSize(13).font("Helvetica").text(params.volunteerName);
    doc.moveDown(1);
    doc.fontSize(14).font("Helvetica-Bold").text("NGO");
    doc.moveDown(0.2);
    doc.fontSize(13).font("Helvetica").text(params.ngoName);
    doc.moveDown(1);
    doc.fontSize(14).font("Helvetica-Bold").text("Campaign");
    doc.moveDown(0.2);
    doc.fontSize(13).font("Helvetica").text(params.campaignTitle);
    doc.moveDown(2);
    doc.fontSize(11).font("Helvetica").text(`Verify this certificate at:`, { align: "center" });
    doc.moveDown(0.2);
    doc.fontSize(10).font("Helvetica-Oblique").fillColor("blue").text(verifyUrl, { align: "center" });
    doc.fillColor("black");
    return new Promise((resolve, reject) => {
        stream.on("finish", () => resolve(`/uploads/certificates/${filename}`));
        stream.on("error", reject);
        doc.end();
    });
}
const issueSchema = zod_1.z.object({
    campaignId: zod_1.z.string().min(1),
    volunteerUserId: zod_1.z.string().min(1),
});
exports.certificatesRouter.post("/issue", authJwt_1.requireAuth, (0, rbac_1.requireRole)(["NGO"]), async (req, res, next) => {
    try {
        const ngoUserId = req.auth.userId;
        const body = issueSchema.parse(req.body);
        const [campaign, application, participation] = await Promise.all([
            prisma_1.prisma.campaign.findUnique({ where: { id: body.campaignId } }),
            prisma_1.prisma.campaignApplication.findUnique({
                where: { campaignId_volunteerUserId: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId } },
            }),
            prisma_1.prisma.participation.findUnique({
                where: { campaignId_volunteerUserId: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId } },
            }),
        ]);
        if (!campaign)
            return res.status(404).json({ error: "Campaign not found" });
        if (campaign.ngoUserId !== ngoUserId)
            return res.status(403).json({ error: "Not your campaign" });
        if (!application || application.status !== "SELECTED")
            return res.status(400).json({ error: "Volunteer not selected for this campaign" });
        if (!participation || participation.attendanceStatus !== "COMPLETED") {
            return res.status(400).json({ error: "Volunteer participation not completed" });
        }
        const existing = await prisma_1.prisma.certificate.findFirst({
            where: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId },
        });
        if (existing)
            return res.status(409).json({ error: "Certificate already issued for this volunteer/campaign" });
        const certificateUniqueId = await generateUniqueCertificateId();
        const issuedAt = new Date();
        const payloadJson = buildVerifiablePayload({
            certificateUniqueId,
            volunteerUserId: body.volunteerUserId,
            ngoUserId,
            campaignId: body.campaignId,
            issuedAt,
        });
        const { payloadHash, signature } = computePayloadHashAndSignature(payloadJson);
        const [volunteerProfile, ngoProfile] = await Promise.all([
            prisma_1.prisma.volunteerProfile.findUnique({ where: { userId: body.volunteerUserId } }),
            prisma_1.prisma.ngoProfile.findUnique({ where: { userId: ngoUserId } }),
        ]);
        if (!volunteerProfile || !ngoProfile)
            return res.status(404).json({ error: "Volunteer/NGO profile not found" });
        const volunteerName = volunteerProfile.userId; // MVP has no display name in schema; we show userId.
        const pdfUrl = await writeCertificatePdf({
            certificateUniqueId,
            volunteerName,
            ngoName: ngoProfile.name,
            campaignTitle: campaign.title,
            issuedAt,
        });
        const certificate = await prisma_1.prisma.certificate.create({
            data: {
                certificateUniqueId,
                volunteerUserId: body.volunteerUserId,
                ngoUserId,
                campaignId: body.campaignId,
                issuedAt,
                verifiablePayloadHash: payloadHash,
                signature,
                pdfUrl,
            },
            select: {
                certificateUniqueId: true,
                issuedAt: true,
                pdfUrl: true,
                verifiablePayloadHash: true,
            },
        });
        res.status(201).json({ ok: true, certificate });
    }
    catch (e) {
        next(e);
    }
});
exports.certificatesRouter.get("/:certificateUniqueId", async (req, res, next) => {
    try {
        const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
            ? req.params.certificateUniqueId[0]
            : req.params.certificateUniqueId;
        const certificate = await prisma_1.prisma.certificate.findUnique({
            where: { certificateUniqueId },
            include: {
                volunteer: true,
                ngo: true,
                campaign: true,
            },
        });
        if (!certificate)
            return res.status(404).json({ error: "Certificate not found" });
        res.json({
            certificateUniqueId: certificate.certificateUniqueId,
            issuedAt: certificate.issuedAt,
            volunteerUserId: certificate.volunteerUserId,
            ngoUserId: certificate.ngoUserId,
            campaignId: certificate.campaignId,
            pdfUrl: certificate.pdfUrl,
            ngoName: certificate.ngo.name,
            campaignTitle: certificate.campaign.title,
        });
    }
    catch (e) {
        next(e);
    }
});
exports.certificatesRouter.get("/:certificateUniqueId/download", async (req, res, next) => {
    try {
        const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
            ? req.params.certificateUniqueId[0]
            : req.params.certificateUniqueId;
        const certificate = await prisma_1.prisma.certificate.findUnique({ where: { certificateUniqueId } });
        if (!certificate)
            return res.status(404).json({ error: "Certificate not found" });
        const filename = `${certificate.certificateUniqueId}.pdf`;
        const filePath = path_1.default.join(process.cwd(), "uploads", "certificates", filename);
        if (!fs_1.default.existsSync(filePath))
            return res.status(404).json({ error: "PDF not found" });
        res.sendFile(filePath);
    }
    catch (e) {
        next(e);
    }
});
exports.certificatesRouter.post("/:certificateUniqueId/verify", async (req, res, next) => {
    try {
        const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
            ? req.params.certificateUniqueId[0]
            : req.params.certificateUniqueId;
        const certificate = await prisma_1.prisma.certificate.findUnique({ where: { certificateUniqueId } });
        if (!certificate)
            return res.status(404).json({ error: "Certificate not found" });
        const payloadJson = buildVerifiablePayload({
            certificateUniqueId: certificate.certificateUniqueId,
            volunteerUserId: certificate.volunteerUserId,
            ngoUserId: certificate.ngoUserId,
            campaignId: certificate.campaignId,
            issuedAt: certificate.issuedAt,
        });
        const { payloadHash: expectedHash, signature: expectedSignature } = computePayloadHashAndSignature(payloadJson);
        const valid = expectedHash === certificate.verifiablePayloadHash && expectedSignature === certificate.signature;
        res.json({
            certificateUniqueId: certificate.certificateUniqueId,
            valid,
            expectedHash,
            expectedSignature,
        });
    }
    catch (e) {
        next(e);
    }
});

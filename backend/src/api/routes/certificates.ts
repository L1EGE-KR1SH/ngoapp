import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Router } from "express";
import { z } from "zod";
import PDFDocument from "pdfkit";

import { prisma } from "../../db/prisma";
import { requireAuth } from "../../middleware/authJwt";
import { requireRole } from "../../middleware/rbac";

export const certificatesRouter = Router();

const signatureSecret = process.env.CERTIFICATE_SIGNATURE_SECRET ?? "dev-certificate-signature-secret";

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function buildVerifiablePayload(params: {
  certificateUniqueId: string;
  volunteerUserId: string;
  ngoUserId: string;
  campaignId: string;
  issuedAt: Date;
}) {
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

function computePayloadHashAndSignature(payloadJson: string) {
  const payloadHash = sha256(payloadJson);
  const signature = crypto.createHmac("sha256", signatureSecret).update(payloadHash).digest("hex");
  return { payloadHash, signature };
}

async function generateUniqueCertificateId() {
  for (let i = 0; i < 10; i++) {
    const candidate = `CERT-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const existing = await prisma.certificate.findUnique({ where: { certificateUniqueId: candidate } });
    if (!existing) return candidate;
  }
  throw new Error("Failed to generate unique certificate id");
}

function generatePdfBuffer(doc: PDFDocument) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (d: Buffer) => chunks.push(d));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

async function writeCertificatePdf(params: {
  certificateUniqueId: string;
  volunteerName: string;
  ngoName: string;
  campaignTitle: string;
  issuedAt: Date;
}) {
  const uploadsDir = path.join(process.cwd(), "uploads", "certificates");
  fs.mkdirSync(uploadsDir, { recursive: true });

  const filename = `${params.certificateUniqueId}.pdf`;
  const filePath = path.join(uploadsDir, filename);

  const verifyUrl = `${process.env.FRONTEND_URL ?? "http://localhost:3000"}/certificates/${params.certificateUniqueId}/verify`;

  const doc = new PDFDocument({ size: "A4", margin: 50 });
  const stream = fs.createWriteStream(filePath);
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

  return new Promise<string>((resolve, reject) => {
    stream.on("finish", () => resolve(`/uploads/certificates/${filename}`));
    stream.on("error", reject);
    doc.end();
  });
}

const issueSchema = z.object({
  campaignId: z.string().min(1),
  volunteerUserId: z.string().min(1),
});

certificatesRouter.post("/issue", requireAuth, requireRole(["NGO"]), async (req, res, next) => {
  try {
    const ngoUserId = req.auth!.userId;
    const body = issueSchema.parse(req.body);

    const [campaign, application, participation] = await Promise.all([
      prisma.campaign.findUnique({ where: { id: body.campaignId } }),
      prisma.campaignApplication.findUnique({
        where: { campaignId_volunteerUserId: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId } },
      }),
      prisma.participation.findUnique({
        where: { campaignId_volunteerUserId: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId } },
      }),
    ]);

    if (!campaign) return res.status(404).json({ error: "Campaign not found" });
    if (campaign.ngoUserId !== ngoUserId) return res.status(403).json({ error: "Not your campaign" });
    if (!application || application.status !== "SELECTED") return res.status(400).json({ error: "Volunteer not selected for this campaign" });
    if (!participation || participation.attendanceStatus !== "COMPLETED") {
      return res.status(400).json({ error: "Volunteer participation not completed" });
    }

    const existing = await prisma.certificate.findFirst({
      where: { campaignId: body.campaignId, volunteerUserId: body.volunteerUserId },
    });
    if (existing) return res.status(409).json({ error: "Certificate already issued for this volunteer/campaign" });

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
      prisma.volunteerProfile.findUnique({ where: { userId: body.volunteerUserId } }),
      prisma.ngoProfile.findUnique({ where: { userId: ngoUserId } }),
    ]);

    if (!volunteerProfile || !ngoProfile) return res.status(404).json({ error: "Volunteer/NGO profile not found" });

    const volunteerName = volunteerProfile.userId; // MVP has no display name in schema; we show userId.
    const pdfUrl = await writeCertificatePdf({
      certificateUniqueId,
      volunteerName,
      ngoName: ngoProfile.name,
      campaignTitle: campaign.title,
      issuedAt,
    });

    const certificate = await prisma.certificate.create({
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
  } catch (e) {
    next(e);
  }
});

certificatesRouter.get("/:certificateUniqueId", async (req, res, next) => {
  try {
    const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
      ? req.params.certificateUniqueId[0]
      : req.params.certificateUniqueId;

    const certificate = await prisma.certificate.findUnique({
      where: { certificateUniqueId },
      include: {
        volunteer: true,
        ngo: true,
        campaign: true,
      },
    });
    if (!certificate) return res.status(404).json({ error: "Certificate not found" });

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
  } catch (e) {
    next(e);
  }
});

certificatesRouter.get("/:certificateUniqueId/download", async (req, res, next) => {
  try {
    const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
      ? req.params.certificateUniqueId[0]
      : req.params.certificateUniqueId;

    const certificate = await prisma.certificate.findUnique({ where: { certificateUniqueId } });
    if (!certificate) return res.status(404).json({ error: "Certificate not found" });

    const filename = `${certificate.certificateUniqueId}.pdf`;
    const filePath = path.join(process.cwd(), "uploads", "certificates", filename);

    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "PDF not found" });

    res.sendFile(filePath);
  } catch (e) {
    next(e);
  }
});

certificatesRouter.post("/:certificateUniqueId/verify", async (req, res, next) => {
  try {
    const certificateUniqueId = Array.isArray(req.params.certificateUniqueId)
      ? req.params.certificateUniqueId[0]
      : req.params.certificateUniqueId;

    const certificate = await prisma.certificate.findUnique({ where: { certificateUniqueId } });
    if (!certificate) return res.status(404).json({ error: "Certificate not found" });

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
  } catch (e) {
    next(e);
  }
});


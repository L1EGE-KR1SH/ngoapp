import { Router } from "express";

import { requireAuth } from "../../middleware/authJwt";

export const applicationsRouter = Router();

applicationsRouter.get("/", requireAuth, (_req, res) => {
  res.status(501).json({ error: "Not implemented" });
});

applicationsRouter.post("/", requireAuth, (_req, res) => {
  res.status(501).json({ error: "Not implemented" });
});


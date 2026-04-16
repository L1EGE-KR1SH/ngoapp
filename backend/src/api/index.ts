import { Router } from "express";

import { authRouter } from "./routes/auth";
import { ngoRouter } from "./routes/ngos";
import { campaignsRouter } from "./routes/campaigns";
import { volunteersRouter } from "./routes/volunteers";
import { applicationsRouter } from "./routes/applications";
import { certificatesRouter } from "./routes/certificates";
import { recommendationsRouter } from "./routes/recommendations";
import { adminRouter } from "./routes/admin";
import { feedRouter } from "./routes/feed";

export const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/ngo", ngoRouter);
apiRouter.use("/campaigns", campaignsRouter);
apiRouter.use("/applications", applicationsRouter);
apiRouter.use("/volunteer", volunteersRouter);
apiRouter.use("/certificates", certificatesRouter);
apiRouter.use("/recommendations", recommendationsRouter);
apiRouter.use("/feed", feedRouter);
apiRouter.use("/admin", adminRouter);


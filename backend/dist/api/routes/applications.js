"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applicationsRouter = void 0;
const express_1 = require("express");
const authJwt_1 = require("../../middleware/authJwt");
exports.applicationsRouter = (0, express_1.Router)();
exports.applicationsRouter.get("/", authJwt_1.requireAuth, (_req, res) => {
    res.status(501).json({ error: "Not implemented" });
});
exports.applicationsRouter.post("/", authJwt_1.requireAuth, (_req, res) => {
    res.status(501).json({ error: "Not implemented" });
});

"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prisma = void 0;
const client_1 = require("../generated/prisma/client");
const adapter_pg_1 = require("@prisma/adapter-pg");
// PrismaClient should be instantiated once in production. In dev, Cursor/TS reloads can
// create multiple instances; this pattern prevents connection storms.
const globalForPrisma = global;
exports.prisma = globalForPrisma.prisma ??
    new client_1.PrismaClient({
        adapter: new adapter_pg_1.PrismaPg({
            connectionString: process.env.DATABASE_URL ?? "",
        }),
    });
if (process.env.NODE_ENV !== "production")
    globalForPrisma.prisma = exports.prisma;

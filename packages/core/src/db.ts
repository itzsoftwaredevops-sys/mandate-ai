import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  mandatePrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.mandatePrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.mandatePrisma = prisma;
}

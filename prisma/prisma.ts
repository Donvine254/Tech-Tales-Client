import { PrismaClient } from "../src/generated/prisma/client";
import { readReplicas } from "@prisma/extension-read-replicas";
import { PrismaPg } from "@prisma/adapter-pg";

// Main client (Primary database)
const primaryAdapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL as string,
});

const mainClient = new PrismaClient({
  adapter: primaryAdapter,
});

// Replica client
const replicaAdapter = new PrismaPg({
  connectionString: process.env.DATABASE_REPLICA_URL as string,
});

const replicaClient = new PrismaClient({
  adapter: replicaAdapter,
});

// Extend main client with read replicas
const client = mainClient.$extends(
  readReplicas({
    replicas: [replicaClient],
  }),
);

type ExtendedPrismaClient = typeof client;

declare global {
  var prisma: ExtendedPrismaClient | undefined;
}

// biome-ignore lint/suspicious/noRedeclare: singleton
const prisma = globalThis.prisma ?? client;
globalThis.prisma = prisma;

export default prisma as ExtendedPrismaClient;

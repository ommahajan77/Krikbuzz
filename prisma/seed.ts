import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.match.upsert({
    where: { id: "demo" },
    update: {},
    create: {
      id: "demo",
      title: "IND vs AUS - Live Demo Match",
      teamA: "IND",
      teamB: "AUS",
      status: "LIVE",
      currentInnings: 1,
      currentOver: 0,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
    },
  });
  console.log("Seeded match: demo");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
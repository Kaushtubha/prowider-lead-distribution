import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Create Services
  const service1 = await prisma.service.upsert({
    where: { name: "Service 1" },
    update: {},
    create: { id: 1, name: "Service 1" },
  });
  const service2 = await prisma.service.upsert({
    where: { name: "Service 2" },
    update: {},
    create: { id: 2, name: "Service 2" },
  });
  const service3 = await prisma.service.upsert({
    where: { name: "Service 3" },
    update: {},
    create: { id: 3, name: "Service 3" },
  });

  console.log("✅ Services created:", service1.name, service2.name, service3.name);

  // Create 8 Providers
  const providers = [];
  for (let i = 1; i <= 8; i++) {
    const provider = await prisma.provider.upsert({
      where: { name: `Provider ${i}` },
      update: {},
      create: {
        id: i,
        name: `Provider ${i}`,
        monthlyQuota: 10,
        leadsReceived: 0,
      },
    });
    providers.push(provider);
  }
  console.log(`✅ ${providers.length} providers created`);

  // Initialize AllocationState for each service pool
  // Service 1 optional pool: Providers 2, 3, 4
  await prisma.allocationState.upsert({
    where: { serviceId_poolKey: { serviceId: 1, poolKey: "optional_pool" } },
    update: {},
    create: { serviceId: 1, poolKey: "optional_pool", lastIndex: 0 },
  });

  // Service 2 optional pool: Providers 6, 7, 8
  await prisma.allocationState.upsert({
    where: { serviceId_poolKey: { serviceId: 2, poolKey: "optional_pool" } },
    update: {},
    create: { serviceId: 2, poolKey: "optional_pool", lastIndex: 0 },
  });

  // Service 3 optional pool: Providers 2, 3, 5, 6, 7, 8
  await prisma.allocationState.upsert({
    where: { serviceId_poolKey: { serviceId: 3, poolKey: "optional_pool" } },
    update: {},
    create: { serviceId: 3, poolKey: "optional_pool", lastIndex: 0 },
  });

  console.log("✅ Allocation states initialized");
  console.log("🎉 Seeding complete!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

/**
 * Upserts the plan catalogue from src/config/billing.js into the database, and
 * makes sure every existing account has a subscription row (defaulting to Free).
 *
 * Safe to re-run: it updates plans in place by their key and only creates the
 * subscriptions that are missing, so it doubles as the backfill for accounts
 * that predate billing.
 *
 * Usage: npm run seed:plans
 */

require("dotenv").config();

const { sequelize } = require("../config/db");
const Plan = require("../models/Plan");
const { PLANS } = require("../config/billing");

async function run() {
  await sequelize.authenticate();

  for (const plan of PLANS) {
    const [row, created] = await Plan.findOrCreate({ where: { key: plan.key }, defaults: plan });
    if (!created) await row.update(plan);
    console.log(`  ${created ? "created" : "updated"} plan: ${plan.key} (${plan.priceMinor === 0 ? "free" : plan.currency + " " + plan.priceMinor / 100})`);
  }

  // Backfill: any account without a subscription gets a Free one.
  await sequelize.query(`
    INSERT INTO subscriptions (id, "userId", "planKey", status, provider, "createdAt", "updatedAt")
    SELECT gen_random_uuid(), u.id, 'free', 'active', 'none', NOW(), NOW()
    FROM users u
    WHERE NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s."userId" = u.id)
    ON CONFLICT ("userId") DO NOTHING
  `);
  console.log("Done.");
}

run()
  .then(() => sequelize.close())
  .catch(async (error) => {
    console.error("Seed failed:", error.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });

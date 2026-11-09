// AUTO_MIGRATE exists for hosts with no shell or pre-deploy step (Render's free
// plan). This boots the real server.js against a brand-new empty database, once
// with the flag and once without, so a regression cannot silently leave staging
// with no tables.
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const net = require("node:net");
const { Sequelize } = require("sequelize");
const { hasDb, waitFor } = require("./helpers");

const freePort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

describe("AUTO_MIGRATE", { skip: !hasDb && "set TEST_DATABASE_URL to run integration tests" }, () => {
  let admin;
  const created = [];
  const base = () => new URL(process.env.TEST_DATABASE_URL);

  before(() => {
    admin = new Sequelize(process.env.TEST_DATABASE_URL, { dialect: "postgres", logging: false });
  });

  after(async () => {
    for (const name of created) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.close();
  });

  async function bootOnEmptyDatabase(autoMigrate) {
    const name = `ech_automigrate_${process.pid}_${autoMigrate ? "on" : "off"}`;
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
    created.push(name);
    const url = base();
    url.pathname = `/${name}`;

    const port = await freePort();
    let output = "";
    const child = spawn(process.execPath, ["server.js"], {
      cwd: path.join(__dirname, ".."),
      env: {
        ...process.env,
        NODE_ENV: "development",
        DATABASE_URL: url.toString(),
        PORT: String(port),
        JWT_SECRET: "auto-migrate-test-secret-auto-migrate-test-0123",
        CLIENT_ORIGIN: "http://localhost:3000",
        ...(autoMigrate ? { AUTO_MIGRATE: "true" } : { AUTO_MIGRATE: "" }),
        UPLOAD_DIR: path.join(require("node:os").tmpdir(), `ech-automigrate-${process.pid}`)
      }
    });
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    const up = await waitFor(
      async () => {
        try {
          return (await fetch(`http://127.0.0.1:${port}/health/ready`)).status === 200;
        } catch {
          return false;
        }
      },
      { timeout: 30000, interval: 100 }
    );

    const probe = new Sequelize(url.toString(), { dialect: "postgres", logging: false });
    const tables = await probe.query("SELECT tablename FROM pg_tables WHERE schemaname='public'", { type: "SELECT" });
    const plans = tables.some((t) => t.tablename === "plans") ? await probe.query('SELECT key FROM plans', { type: "SELECT" }) : [];
    await probe.close();
    child.kill("SIGTERM");
    await new Promise((resolve) => child.once("exit", resolve));
    return { up, tables, plans, output };
  }

  it("creates the schema and seeds the plans before listening when the flag is on", async () => {
    const result = await bootOnEmptyDatabase(true);
    assert.ok(result.up, `the API did not become ready:\n${result.output.slice(-800)}`);
    assert.ok(result.tables.length > 10, "tables were created");
    assert.ok(result.plans.length >= 1, "plans were seeded");
    assert.match(result.output, /AUTO_MIGRATE is on/);
  });

  it("does nothing to the schema when the flag is off", async () => {
    const result = await bootOnEmptyDatabase(false);
    assert.equal(result.tables.length, 0, "no tables without the flag");
    assert.doesNotMatch(result.output, /AUTO_MIGRATE is on/);
  });
});

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2]);
const dataDir = process.argv[3];

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres_test_password",
  port,
  persistent: false,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

async function shutdown() {
  try {
    await pg.stop();
  } catch {
    // ignore stop errors on exit
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // ignore Windows cleanup timing race
  }
  process.exit(0);
}

await pg.initialise();
await pg.start();
await pg.createDatabase("thol_test");

console.log(
  `PG_READY:postgresql://postgres:postgres_test_password@127.0.0.1:${port}/thol_test`,
);

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (line.trim() === "STOP") {
    void shutdown();
  }
});
rl.on("close", () => {
  void shutdown();
});
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());


import fs from "node:fs";

export const E2E_DB_PATH = "/tmp/kriyaekspor-e2e.db";

export default async function globalSetup() {
  for (const suffix of ["", "-wal", "-shm"]) {
    fs.rmSync(`${E2E_DB_PATH}${suffix}`, { force: true });
  }
}

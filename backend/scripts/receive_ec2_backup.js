/**
 * Local HTTP receiver to receive a MongoDB backup (.zip or .gz) pushed from EC2 via curl,
 * save it to ./backups/, and optionally restore it into local MongoDB (--restore).
 *
 * Usage (from backend/):
 *   node scripts/receive_ec2_backup.js [--port 4545] [--token <secret>] [--restore]
 */

require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1].trim()
    : null;
};

const port = Number(getFlagValue("--port") || 4545);
const token = getFlagValue("--token") || crypto.randomBytes(12).toString("hex");
const shouldRestore = flags.has("--restore");
const backupsDir = path.resolve(__dirname, "../backups");

fs.mkdirSync(backupsDir, { recursive: true });

const restoreLocal = (archivePath) => {
  const mongoUri = process.env.MONGO_URI;
  const dbName = process.env.DB_NAME;
  if (!mongoUri || !dbName) {
    throw new Error("MONGO_URI and DB_NAME must be set in backend/.env");
  }

  console.log(`Restoring ${archivePath} into local MongoDB (${dbName})...`);
  if (archivePath.endsWith(".zip")) {
    const tmpDir = fs.mkdtempSync("/tmp/restore_");
    try {
      execFileSync("unzip", ["-q", archivePath, "-d", tmpDir], { stdio: "inherit" });
      const findDbDir = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            const full = path.join(dir, entry.name);
            if (entry.name === dbName) return full;
            const nested = findDbDir(full);
            if (nested) return nested;
          }
        }
        return null;
      };
      const dbDir = findDbDir(tmpDir);
      if (!dbDir) {
        throw new Error(`Could not find '${dbName}' directory inside ${archivePath}`);
      }
      execFileSync(
        "mongorestore",
        [`--uri=${mongoUri}`, `--db=${dbName}`, "--drop", dbDir],
        { stdio: "inherit" }
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } else if (archivePath.endsWith(".gz")) {
    execFileSync(
      "mongorestore",
      [`--uri=${mongoUri}`, `--archive=${archivePath}`, "--gzip", "--drop"],
      { stdio: "inherit" }
    );
  } else {
    throw new Error(`Unsupported file format: ${archivePath} (expected .zip or .gz)`);
  }
  console.log("Local MongoDB restore complete!");
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (req.method !== "POST" || url.pathname !== "/upload") {
    res.writeHead(404, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ success: false, message: "Use POST /upload" }));
  }

  if (req.headers["x-backup-token"] !== token) {
    res.writeHead(401, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ success: false, message: "Invalid token" }));
  }

  const rawName = path.basename(url.searchParams.get("filename") || `ec2_backup_${Date.now()}.zip`);
  const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const outPath = path.join(backupsDir, safeName);

  const writeStream = fs.createWriteStream(outPath);
  req.pipe(writeStream);

  writeStream.on("finish", () => {
    const sizeBytes = fs.statSync(outPath).size;
    console.log(`Received backup: ${outPath} (${sizeBytes} bytes)`);
    try {
      if (shouldRestore) {
        restoreLocal(outPath);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, path: outPath, sizeBytes, restored: shouldRestore }));
      console.log("Done. Shutting down receiver.");
      server.close(() => process.exit(0));
    } catch (err) {
      console.error("Restore failed:", err.message);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, message: err.message }));
    }
  });

  writeStream.on("error", (err) => {
    console.error("Write error:", err);
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: false, message: err.message }));
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Listening for backup upload on port ${port}...`);
  console.log(`\nRun this on EC2 (replace <YOUR_LOCAL_IP_OR_TUNNEL_URL> and <BACKUP_FILE>):`);
  console.log(
    `curl -X POST -H "x-backup-token: ${token}" --data-binary @<BACKUP_FILE> "http://<YOUR_LOCAL_IP_OR_TUNNEL_URL>:${port}/upload?filename=<BACKUP_FILE>"\n`
  );
});

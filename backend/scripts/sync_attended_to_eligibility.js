/**
 * Find students who have an exam attempt for a schedule but are missing from
 * schedule.eligibility.admissionNo, and add them to eligibility.admissionNo.
 *
 * Usage:
 *   node scripts/sync_attended_to_eligibility.js [--date YYYY-MM-DD] [--category university|normal|retest] [--dept <name>] [--all-dates] [--dry-run]
 *
 * Examples:
 *   node scripts/sync_attended_to_eligibility.js --dept Civil --dry-run
 *   node scripts/sync_attended_to_eligibility.js --dept "Civil Engineering"
 *   node scripts/sync_attended_to_eligibility.js --category university
 *   node scripts/sync_attended_to_eligibility.js --all-dates --dry-run
 */

require("dotenv").config();
const { MongoClient } = require("mongodb");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const valueFlags = new Set(["--date", "--category", "--dept", "--department"]);
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1].trim()
    : null;
};

if (flags.has("--help") || flags.has("-h")) {
  console.log(
    "Usage: node scripts/sync_attended_to_eligibility.js [--date YYYY-MM-DD] [--category university|normal|retest] [--dept <name>] [--all-dates] [--dry-run]"
  );
  process.exit(0);
}

const getTodayIST = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const targetDate = getFlagValue("--date") || getTodayIST();
const categoryFilter = getFlagValue("--category");
const deptFilter = getFlagValue("--dept") || getFlagValue("--department");
const allDates = flags.has("--all-dates");
const dryRun = flags.has("--dry-run");

(async () => {
  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME);

  try {
    const dayStart = new Date(`${targetDate}T00:00:00.000+05:30`);
    const dayEnd = new Date(`${targetDate}T23:59:59.999+05:30`);

    const scheduleQuery = {
      status: { $nin: ["Cancelled", "cancelled", "CANCELLED"] },
      ...(!allDates
        ? {
            $or: [
              { date: targetDate },
              { startTime: { $gte: dayStart, $lte: dayEnd } },
            ],
          }
        : {}),
      ...(categoryFilter
        ? { category: { $regex: new RegExp(`^${categoryFilter}$`, "i") } }
        : {}),
      ...(deptFilter
        ? { "eligibility.department": { $regex: new RegExp(deptFilter, "i") } }
        : {}),
    };

    const schedules = await db
      .collection("schedule")
      .find(scheduleQuery)
      .sort({ startTime: 1 })
      .toArray();

    console.log(`Scope: ${allDates ? "ALL DATES" : `Date (IST) ${targetDate}`}`);
    if (categoryFilter) console.log(`Category: ${categoryFilter}`);
    if (deptFilter) console.log(`Department filter: ${deptFilter}`);
    console.log(`Matching schedules: ${schedules.length}\n`);

    if (schedules.length === 0) return;

    // Preload student lookup map (admissionNo / registerNo / username -> student)
    const allStudents = await db
      .collection("students")
      .find({}, { projection: { admissionNo: 1, registerNo: 1, username: 1, name: 1 } })
      .toArray();

    const studentByKey = new Map();
    for (const s of allStudents) {
      for (const raw of [s.admissionNo, s.registerNo, s.username]) {
        const k = String(raw || "").trim().toUpperCase();
        if (k) studentByKey.set(k, s);
      }
    }

    let totalMissingFound = 0;
    let totalSchedulesUpdated = 0;

    for (const sched of schedules) {
      const idForms = [sched._id, String(sched._id)];
      const attempts = await db
        .collection("exam")
        .find(
          { $or: [{ testId: { $in: idForms } }, { test_id: { $in: idForms } }] },
          { projection: { admissionNo: 1, registerNo: 1, username: 1 } }
        )
        .toArray();

      if (attempts.length === 0) continue;

      const existingEligible = Array.isArray(sched.eligibility?.admissionNo)
        ? sched.eligibility.admissionNo
        : [];
      const existingUpperSet = new Set(
        existingEligible.map((a) => String(a || "").trim().toUpperCase()).filter(Boolean)
      );

      // Expand existingUpperSet with all known ID forms of already-eligible students
      for (const key of [...existingUpperSet]) {
        const stu = studentByKey.get(key);
        if (stu) {
          for (const raw of [stu.admissionNo, stu.registerNo, stu.username]) {
            const k = String(raw || "").trim().toUpperCase();
            if (k) existingUpperSet.add(k);
          }
        }
      }

      const toAdd = [];
      for (const ex of attempts) {
        const candidateKeys = [ex.admissionNo, ex.registerNo, ex.username]
          .map((v) => String(v || "").trim().toUpperCase())
          .filter(Boolean);

        const alreadyEligible = candidateKeys.some((k) => existingUpperSet.has(k));
        if (!alreadyEligible) {
          const stu = candidateKeys.map((k) => studentByKey.get(k)).find(Boolean);
          const idToInsert = String(
            stu?.admissionNo || ex.admissionNo || stu?.username || ex.username || ""
          ).trim();

          if (idToInsert) {
            toAdd.push(idToInsert);
            for (const raw of [
              idToInsert,
              stu?.admissionNo,
              stu?.registerNo,
              stu?.username,
              ex.admissionNo,
              ex.registerNo,
            ]) {
              const k = String(raw || "").trim().toUpperCase();
              if (k) existingUpperSet.add(k);
            }
          }
        }
      }

      if (toAdd.length > 0) {
        totalMissingFound += toAdd.length;
        console.log(
          `Schedule ${sched._id} (testcode: ${sched.testcode || "-"}, dept: ${sched.eligibility?.department || "-"}): adding ${toAdd.length} student(s) ->`,
          toAdd
        );

        if (!dryRun) {
          await db.collection("schedule").updateOne(
            { _id: sched._id },
            {
              $addToSet: { "eligibility.admissionNo": { $each: toAdd } },
              $set: { updatedAt: new Date() },
            }
          );
          totalSchedulesUpdated += 1;
        }
      }
    }

    console.log(
      `\nDone. Total unassigned attended students found: ${totalMissingFound}${
        dryRun ? " [DRY RUN - no changes made]" : `, schedules updated: ${totalSchedulesUpdated}`
      }`
    );
  } finally {
    await client.close();
  }
})().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

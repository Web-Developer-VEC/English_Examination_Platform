/**
 * Move submitted retest exam attempt(s) into the matching University schedule
 * for a given date (and optional department), matching by questionSetId / questionCode.
 *
 * Usage (from backend/):
 *   node scripts/move_retest_to_university.js <YYYY-MM-DD> [department] [--dry-run]
 *
 * Examples:
 *   node scripts/move_retest_to_university.js 2026-12-24 --dry-run
 *   node scripts/move_retest_to_university.js 2026-12-24 "Electronics and Communication Engineering" --dry-run
 *   node scripts/move_retest_to_university.js 2026-12-24 "Electronics and Communication Engineering"
 */

require("dotenv").config();
const { ObjectId } = require("mongodb");
const { connectDB, getDB } = require("../config/db");
const { generateAndSaveClassReportForSchedule } = require("../service/class_report.service");

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((a) => a !== "--dry-run");

const targetDate = positional[0];
const targetDepartment = positional[1] || null;

if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || args.includes("--help") || args.includes("-h")) {
  console.log(
    'Usage: node scripts/move_retest_to_university.js <YYYY-MM-DD> [department] [--dry-run]'
  );
  process.exit(args.includes("--help") || args.includes("-h") ? 0 : 1);
}

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getScheduleDateIST = (sched) => {
  if (sched?.date && /^\d{4}-\d{2}-\d{2}$/.test(String(sched.date).trim())) {
    return String(sched.date).trim();
  }
  const ref = sched?.startTime || sched?.endTime;
  if (!ref) return null;
  const d = new Date(ref);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};

const toObjectId = (val) => {
  if (!val) return null;
  if (val instanceof ObjectId) return val;
  if (ObjectId.isValid(String(val))) return new ObjectId(String(val));
  return null;
};

(async () => {
  await connectDB();
  const db = getDB();

  try {
    const deptFilter = targetDepartment
      ? { "eligibility.department": { $regex: new RegExp(`^${escapeRegex(targetDepartment)}$`, "i") } }
      : {};

    // 1. Find all non-cancelled retest schedules on targetDate
    const allRetests = await db
      .collection("schedule")
      .find({
        category: { $regex: /^retest$/i },
        status: { $nin: ["Cancelled", "cancelled"] },
        ...deptFilter,
      })
      .toArray();

    const retestSchedules = allRetests.filter((s) => getScheduleDateIST(s) === targetDate);

    if (retestSchedules.length === 0) {
      console.log(`No retest schedules found for date=${targetDate}${targetDepartment ? `, department=${targetDepartment}` : ""}.`);
      process.exit(0);
    }

    // 2. Find all non-cancelled university schedules on targetDate
    const allUniv = await db
      .collection("schedule")
      .find({
        category: { $regex: /^university$/i },
        status: { $nin: ["Cancelled", "cancelled"] },
        ...deptFilter,
      })
      .toArray();

    const univSchedules = allUniv.filter((s) => getScheduleDateIST(s) === targetDate);

    console.log(
      `Found ${retestSchedules.length} retest schedule(s) and ${univSchedules.length} university schedule(s) on ${targetDate}${dryRun ? " [DRY RUN]" : ""}.`
    );

    const touchedUnivSchedules = new Map();
    let totalMoved = 0;
    let totalOverwritten = 0;

    for (const retestSched of retestSchedules) {
      const retestQId = retestSched.questionSetId ? String(retestSched.questionSetId) : null;
      const retestQCode = String(retestSched.questionCode || "").trim().toLowerCase();
      const retestDept = String(retestSched.eligibility?.department || "").trim().toLowerCase();
      const retestBatch = String(retestSched.eligibility?.batch || "").trim().toLowerCase();

      // Match university schedule by same dept + batch + (questionSetId or questionCode)
      const univSched = univSchedules.find((u) => {
        const uDept = String(u.eligibility?.department || "").trim().toLowerCase();
        const uBatch = String(u.eligibility?.batch || "").trim().toLowerCase();
        if (uDept !== retestDept || uBatch !== retestBatch) return false;

        const uQId = u.questionSetId ? String(u.questionSetId) : null;
        if (retestQId && uQId && retestQId === uQId) return true;

        const uQCode = String(u.questionCode || "").trim().toLowerCase();
        return Boolean(retestQCode && uQCode && retestQCode === uQCode);
      });

      if (!univSched) {
        console.log(
          `[SKIP] Retest ${retestSched.testcode} (${retestSched.questionCode}, sec ${retestSched.eligibility?.section}) -> no matching university schedule found.`
        );
        continue;
      }

      const retestExamDocs = await db
        .collection("exam")
        .find({ testId: { $in: [retestSched._id, String(retestSched._id)] } })
        .toArray();

      console.log(
        `\n[MATCH] Retest ${retestSched.testcode} (${retestSched.questionCode}, sec ${retestSched.eligibility?.section}) -> Univ ${univSched.testcode} (${univSched.questionCode}) | ${retestExamDocs.length} attempt(s)`
      );

      if (retestExamDocs.length === 0) continue;

      const movedAdmissions = [];

      for (const examDoc of retestExamDocs) {
        const admNo = String(examDoc.admissionNo || "").trim();
        const totalQuestions = Number(examDoc.totalQuestions || (Array.isArray(examDoc.questions) ? examDoc.questions.length : 0));
        const prevObtained = Number(examDoc.obtainedMarks || 0);
        const prevTotal = Number(examDoc.totalMarks || 0);

        // University awards 2 marks per question; double if graded at 1 mark/question
        const wasOneMarkPerQ = totalQuestions > 0 && prevTotal === totalQuestions;
        const newObtained = wasOneMarkPerQ ? prevObtained * 2 : prevObtained;
        const newTotal = totalQuestions > 0 ? totalQuestions * 2 : prevTotal;
        const newPct = newTotal > 0 ? Math.round((newObtained / newTotal) * 100) : 0;

        // Check for existing university attempt for the same student + univ schedule
        const existingUnivFilter = {
          testId: { $in: [univSched._id, String(univSched._id)] },
          ...(admNo ? { admissionNo: admNo } : { registerNo: examDoc.registerNo }),
        };
        const existingUniv = await db.collection("exam").findOne(existingUnivFilter);

        console.log(
          `  - Student ${admNo || examDoc.registerNo}: marks ${prevObtained}/${prevTotal} -> ${newObtained}/${newTotal}` +
            (existingUniv ? ` (overwrites existing univ attempt ${existingUniv._id})` : "")
        );

        if (!dryRun) {
          if (existingUniv) {
            await db.collection("exam").deleteOne({ _id: existingUniv._id });
            totalOverwritten++;
          }

          await db.collection("exam").updateOne(
            { _id: examDoc._id },
            {
              $set: {
                testId: univSched._id,
                questionSetId: toObjectId(univSched.questionSetId) || univSched.questionSetId,
                questionCode: univSched.questionCode || examDoc.questionCode,
                title: univSched.title || examDoc.title,
                category: "university",
                cie: null,
                obtainedMarks: newObtained,
                totalMarks: newTotal,
                percentage: newPct,
                updatedAt: new Date(),
              },
            }
          );
        } else if (existingUniv) {
          totalOverwritten++;
        }

        if (admNo) movedAdmissions.push(admNo);
        totalMoved++;
      }

      if (!dryRun && movedAdmissions.length > 0) {
        // Remove moved students from retest schedule eligibility
        await db.collection("schedule").updateOne(
          { _id: retestSched._id },
          { $pull: { "eligibility.admissionNo": { $in: movedAdmissions } } }
        );

        // Add moved students to university schedule eligibility only if it uses an explicit admissionNo list
        if (Array.isArray(univSched.eligibility?.admissionNo) && univSched.eligibility.admissionNo.length > 0) {
          await db.collection("schedule").updateOne(
            { _id: univSched._id },
            { $addToSet: { "eligibility.admissionNo": { $each: movedAdmissions } } }
          );
        }
      }

      touchedUnivSchedules.set(String(univSched._id), univSched);
    }

    if (!dryRun && touchedUnivSchedules.size > 0) {
      console.log(`\nRegenerating ${touchedUnivSchedules.size} University class report(s)...`);
      for (const univSched of touchedUnivSchedules.values()) {
        await generateAndSaveClassReportForSchedule(univSched);
        console.log(`  - Regenerated report for Univ ${univSched.testcode} (${univSched.eligibility?.department})`);
      }
    }

    console.log(
      `\nDone${dryRun ? " (DRY RUN - no DB changes made)" : ""}. Moved: ${totalMoved}, Overwritten: ${totalOverwritten}.`
    );
    process.exit(0);
  } catch (err) {
    console.error("Error:", err);
    process.exit(1);
  }
})();

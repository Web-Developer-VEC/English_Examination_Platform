/**
 * Change testId (and linked schedule testcode) for a specific student's exam attempt.
 *
 * Usage:
 *   node scripts/change_student_testcode.js <admissionNo|registerNo|username> --to-testcode <code> [--from-testcode <code>] [--move-eligibility] [--dry-run]
 *   node scripts/change_student_testcode.js <admissionNo|registerNo|username> --to-testId <scheduleId> [--from-testId <scheduleId>] [--move-eligibility] [--dry-run]
 *
 * Examples:
 *   node scripts/change_student_testcode.js 26VEC106 --to-testcode 482910 --dry-run
 *   node scripts/change_student_testcode.js 113225071001 --from-testcode 111222 --to-testcode 482910 --move-eligibility
 */

require("dotenv").config();
const { MongoClient, ObjectId } = require("mongodb");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const valueFlags = new Set(["--to-testcode", "--from-testcode", "--to-testId", "--from-testId"]);
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1].trim()
    : null;
};

const studentIdentifier = args.find(
  (a, i) => !a.startsWith("--") && !valueFlags.has(args[i - 1])
);
const toTestcode = getFlagValue("--to-testcode");
const fromTestcode = getFlagValue("--from-testcode");
const toTestId = getFlagValue("--to-testId");
const fromTestId = getFlagValue("--from-testId");
const moveEligibility = flags.has("--move-eligibility");
const dryRun = flags.has("--dry-run");

if (
  !studentIdentifier ||
  (!toTestcode && !toTestId) ||
  flags.has("--help") ||
  flags.has("-h")
) {
  console.log(
    "Usage: node scripts/change_student_testcode.js <admissionNo|registerNo|username> --to-testcode <code> [--from-testcode <code>] [--to-testId <id>] [--from-testId <id>] [--move-eligibility] [--dry-run]"
  );
  process.exit(flags.has("--help") || flags.has("-h") ? 0 : 1);
}

(async () => {
  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME);

  try {
    const cleanId = studentIdentifier.trim();
    const student = await db.collection("students").findOne({
      $or: [
        { admissionNo: cleanId },
        { registerNo: cleanId },
        { username: cleanId },
      ],
    });

    if (!student) {
      console.error(`Student not found for identifier: ${cleanId}`);
      process.exitCode = 1;
      return;
    }

    // Find target schedule
    const targetSchedQuery = toTestId
      ? ObjectId.isValid(toTestId)
        ? { _id: new ObjectId(toTestId) }
        : null
      : { testcode: toTestcode };

    if (!targetSchedQuery) {
      console.error(`Invalid --to-testId: ${toTestId}`);
      process.exitCode = 1;
      return;
    }

    const targetSchedule = await db.collection("schedule").findOne(targetSchedQuery);
    if (!targetSchedule) {
      console.error("Target schedule not found.");
      process.exitCode = 1;
      return;
    }

    // Optional source schedule filter
    let sourceSchedule = null;
    if (fromTestcode || fromTestId) {
      const fromQuery = fromTestId
        ? ObjectId.isValid(fromTestId)
          ? { _id: new ObjectId(fromTestId) }
          : null
        : { testcode: fromTestcode };
      if (!fromQuery) {
        console.error(`Invalid --from-testId: ${fromTestId}`);
        process.exitCode = 1;
        return;
      }
      sourceSchedule = await db.collection("schedule").findOne(fromQuery);
      if (!sourceSchedule) {
        console.error("Source schedule not found.");
        process.exitCode = 1;
        return;
      }
    }

    const idForms = [
      student.admissionNo,
      student.username,
      student.registerNo,
    ].filter(Boolean);

    const examFilter = {
      $or: [
        { admissionNo: { $in: idForms } },
        { registerNo: { $in: idForms } },
      ],
      ...(sourceSchedule
        ? { testId: { $in: [sourceSchedule._id, String(sourceSchedule._id)] } }
        : targetSchedule.category
          ? { category: { $regex: new RegExp(`^${targetSchedule.category}$`, "i") } }
          : {}),
    };

    const exams = await db
      .collection("exam")
      .find(examFilter, {
        projection: { _id: 1, testId: 1, questionSetId: 1, questionCode: 1, obtainedMarks: 1, result: 1 },
      })
      .toArray();

    if (exams.length === 0) {
      console.error("No matching exam attempts found for this student.");
      process.exitCode = 1;
      return;
    }

    console.log("Student:", {
      name: student.name,
      admissionNo: student.admissionNo,
      registerNo: student.registerNo,
    });
    console.log("Target Schedule:", {
      _id: String(targetSchedule._id),
      testcode: targetSchedule.testcode,
      questionSetId: String(targetSchedule.questionSetId),
      category: targetSchedule.category,
    });
    console.log(
      "Matching exam attempts to update:",
      exams.map((e) => ({
        examId: String(e._id),
        oldTestId: String(e.testId),
        marks: e.obtainedMarks,
        result: e.result,
      }))
    );

    if (dryRun) {
      console.log("[DRY RUN] No records were modified.");
      return;
    }

    const examIds = exams.map((e) => e._id);
    const examIdForms = examIds.flatMap((id) => [id, String(id)]);

    const examUpdate = await db.collection("exam").updateMany(
      { _id: { $in: examIds } },
      {
        $set: {
          testId: targetSchedule._id,
          questionSetId: targetSchedule.questionSetId,
          ...(targetSchedule.questionCode ? { questionCode: targetSchedule.questionCode } : {}),
          updatedAt: new Date(),
        },
      }
    );
    console.log("Updated exam records:", examUpdate.modifiedCount);

    const malUpdate = await db.collection("malpractice").updateMany(
      { $or: [{ examId: { $in: examIdForms } }, { exam_id: { $in: examIdForms } }] },
      { $set: { testId: targetSchedule._id, updatedAt: new Date() } }
    );
    if (malUpdate.modifiedCount > 0) {
      console.log("Updated malpractice records:", malUpdate.modifiedCount);
    }

    if (moveEligibility) {
      const admToAdd = student.admissionNo || student.username;
      if (admToAdd) {
        await db.collection("schedule").updateOne(
          { _id: targetSchedule._id },
          { $addToSet: { "eligibility.admissionNo": admToAdd } }
        );
        if (sourceSchedule) {
          await db.collection("schedule").updateOne(
            { _id: sourceSchedule._id },
            { $pull: { "eligibility.admissionNo": { $in: idForms } } }
          );
        }
        console.log("Updated schedule eligibility.admissionNo.");
      }
    }
  } finally {
    await client.close();
  }
})().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

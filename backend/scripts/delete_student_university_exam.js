/**
 * Delete University exam attempt(s) and linked malpractice records for a specific student.
 *
 * Usage:
 *   node scripts/delete_student_university_exam.js <admissionNo|registerNo|username> [--testcode <code>] [--remove-from-schedule] [--dry-run]
 *
 * Examples:
 *   node scripts/delete_student_university_exam.js 26VEC106 --dry-run
 *   node scripts/delete_student_university_exam.js 113225071001
 *   node scripts/delete_student_university_exam.js 26VEC106 --testcode 482910 --remove-from-schedule
 */

require("dotenv").config();
const { MongoClient, ObjectId } = require("mongodb");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1]
    : null;
};

const studentIdentifier = args.find(
  (a, i) => !a.startsWith("--") && args[i - 1] !== "--testcode" && args[i - 1] !== "--testId"
);
const testcodeArg = getFlagValue("--testcode");
const testIdArg = getFlagValue("--testId");
const dryRun = flags.has("--dry-run");
const removeFromSchedule = flags.has("--remove-from-schedule");

if (!studentIdentifier || flags.has("--help") || flags.has("-h")) {
  console.log(
    "Usage: node scripts/delete_student_university_exam.js <admissionNo|registerNo|username> [--testcode <code>] [--testId <id>] [--remove-from-schedule] [--dry-run]"
  );
  process.exit(studentIdentifier ? 0 : 1);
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

    const idForms = [
      student.admissionNo,
      student.username,
      student.registerNo,
    ].filter(Boolean);

    let targetScheduleIds = [];
    if (testcodeArg || testIdArg) {
      const schedQuery = { category: { $regex: /^university$/i } };
      if (testcodeArg) schedQuery.testcode = String(testcodeArg).trim();
      if (testIdArg && ObjectId.isValid(testIdArg)) {
        schedQuery._id = new ObjectId(testIdArg);
      }
      const schedules = await db
        .collection("schedule")
        .find(schedQuery, { projection: { _id: 1, testcode: 1 } })
        .toArray();
      if (schedules.length === 0) {
        console.error("No matching university schedule found.");
        process.exitCode = 1;
        return;
      }
      targetScheduleIds = schedules.flatMap((s) => [s._id, String(s._id)]);
    }

    const examFilter = {
      category: { $regex: /^university$/i },
      $or: [
        { admissionNo: { $in: idForms } },
        { registerNo: { $in: idForms } },
      ],
      ...(targetScheduleIds.length > 0
        ? { testId: { $in: targetScheduleIds } }
        : {}),
    };

    const exams = await db
      .collection("exam")
      .find(examFilter, {
        projection: { _id: 1, testId: 1, questionCode: 1, obtainedMarks: 1, result: 1 },
      })
      .toArray();

    const examIds = exams.flatMap((e) => [e._id, String(e._id)]);
    const examTestIds = exams.flatMap((e) =>
      e.testId ? [e.testId, String(e.testId)] : []
    );

    const malpracticeFilter = {
      $or: [
        ...(examIds.length > 0 ? [{ examId: { $in: examIds } }, { exam_id: { $in: examIds } }] : []),
        ...(examTestIds.length > 0
          ? [{ admissionNo: { $in: idForms }, testId: { $in: examTestIds } }]
          : []),
      ],
    };

    const malpracticeCount =
      malpracticeFilter.$or.length > 0
        ? await db.collection("malpractice").countDocuments(malpracticeFilter)
        : 0;

    console.log("Student:", {
      name: student.name,
      admissionNo: student.admissionNo,
      registerNo: student.registerNo,
      department: student.department,
    });
    console.log("Matching university exam attempts:", exams.length);
    console.log("Matching malpractice records:", malpracticeCount);

    if (dryRun) {
      console.log("[DRY RUN] No records were deleted.");
      return;
    }

    if (malpracticeCount > 0) {
      const malRes = await db
        .collection("malpractice")
        .deleteMany(malpracticeFilter);
      console.log("Deleted malpractice records:", malRes.deletedCount);
    }

    const examRes = await db.collection("exam").deleteMany(examFilter);
    console.log("Deleted exam records:", examRes.deletedCount);

    if (student.allowResume) {
      await db
        .collection("students")
        .updateOne({ _id: student._id }, { $set: { allowResume: false } });
      console.log("Reset student allowResume to false.");
    }

    if (removeFromSchedule) {
      const schedPullFilter = {
        category: { $regex: /^university$/i },
        ...(targetScheduleIds.length > 0
          ? { _id: { $in: targetScheduleIds.filter((id) => id instanceof ObjectId) } }
          : {}),
      };
      const schedRes = await db.collection("schedule").updateMany(
        schedPullFilter,
        { $pull: { "eligibility.admissionNo": { $in: idForms } } }
      );
      console.log(
        "Removed student from university schedules:",
        schedRes.modifiedCount
      );
    }
  } finally {
    await client.close();
  }
})().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

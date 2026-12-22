/**
 * Reset entire audio exam data for a specific student:
 * deletes all matching malpractice records, deletes the audio exam attempt(s)
 * (clearing answers selected, timing attended, marks, and audio state),
 * and resets students.allowResume to false so they can start fresh.
 *
 * Usage:
 *   node scripts/delete_student_audio_malpractice.js <admissionNo|registerNo|username> [--testcode <code>] [--questionCode <code>] [--dry-run]
 *
 * Examples:
 *   node scripts/delete_student_audio_malpractice.js 26VEC106 --dry-run
 *   node scripts/delete_student_audio_malpractice.js 113225071001 --testcode 482910
 *   node scripts/delete_student_audio_malpractice.js 26VEC106
 */

require("dotenv").config();
const { MongoClient, ObjectId } = require("mongodb");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const valueFlags = new Set(["--testcode", "--testId", "--questionCode"]);
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1].trim()
    : null;
};

const studentIdentifier = args.find(
  (a, i) => !a.startsWith("--") && !valueFlags.has(args[i - 1])
);
const testcodeArg = getFlagValue("--testcode");
const testIdArg = getFlagValue("--testId");
const questionCodeArg = getFlagValue("--questionCode");
const dryRun = flags.has("--dry-run");

if (!studentIdentifier || flags.has("--help") || flags.has("-h")) {
  console.log(
    "Usage: node scripts/delete_student_audio_malpractice.js <admissionNo|registerNo|username> [--testcode <code>] [--testId <id>] [--questionCode <code>] [--dry-run]"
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

    const idForms = [
      student.admissionNo,
      student.username,
      student.registerNo,
    ].filter(Boolean);

    let targetScheduleIds = [];
    if (testcodeArg || testIdArg) {
      const schedQuery = {};
      if (testcodeArg) schedQuery.testcode = testcodeArg;
      if (testIdArg) {
        if (!ObjectId.isValid(testIdArg)) {
          console.error(`Invalid --testId: ${testIdArg}`);
          process.exitCode = 1;
          return;
        }
        schedQuery._id = new ObjectId(testIdArg);
      }
      const schedules = await db
        .collection("schedule")
        .find(schedQuery, { projection: { _id: 1 } })
        .toArray();
      if (schedules.length === 0) {
        console.error("No matching schedule found.");
        process.exitCode = 1;
        return;
      }
      targetScheduleIds = schedules.flatMap((s) => [s._id, String(s._id)]);
    }

    const examFilter = {
      type: { $regex: /^audio$/i },
      $or: [
        { admissionNo: { $in: idForms } },
        { registerNo: { $in: idForms } },
      ],
      ...(targetScheduleIds.length > 0
        ? { testId: { $in: targetScheduleIds } }
        : {}),
      ...(questionCodeArg
        ? { questionCode: { $regex: new RegExp(`^${questionCodeArg}$`, "i") } }
        : {}),
    };

    const audioExams = await db
      .collection("exam")
      .find(examFilter, {
        projection: {
          _id: 1,
          testId: 1,
          questionCode: 1,
          status: 1,
          result: 1,
          malpractice: 1,
        },
      })
      .toArray();

    const examIds = audioExams.map((e) => e._id);
    const examIdForms = examIds.flatMap((id) => [id, String(id)]);
    const examTestIds = audioExams.flatMap((e) =>
      e.testId ? [e.testId, String(e.testId)] : []
    );

    const malpracticeOrClauses = [
      ...(examIdForms.length > 0
        ? [{ examId: { $in: examIdForms } }, { exam_id: { $in: examIdForms } }]
        : []),
      ...(examTestIds.length > 0
        ? [{ admissionNo: { $in: idForms }, testId: { $in: examTestIds } }]
        : []),
    ];

    const malpracticeFilter =
      malpracticeOrClauses.length > 0
        ? { $or: malpracticeOrClauses }
        : { _id: null };

    const malpracticeCount =
      malpracticeOrClauses.length > 0
        ? await db.collection("malpractice").countDocuments(malpracticeFilter)
        : 0;

    console.log("Student:", {
      name: student.name,
      admissionNo: student.admissionNo,
      registerNo: student.registerNo,
    });
    console.log("Audio exam attempts to delete (answers, timing, marks):", audioExams.length);
    console.log("Malpractice records to delete:", malpracticeCount);

    if (dryRun) {
      console.log("[DRY RUN] No records were modified.");
      return;
    }

    if (malpracticeCount > 0) {
      const malRes = await db
        .collection("malpractice")
        .deleteMany(malpracticeFilter);
      console.log("Deleted malpractice records:", malRes.deletedCount);
    }

    if (examIds.length > 0) {
      const delExamRes = await db
        .collection("exam")
        .deleteMany({ _id: { $in: examIds } });
      console.log("Deleted audio exam attempts:", delExamRes.deletedCount);
    }

    await db
      .collection("students")
      .updateOne(
        { _id: student._id },
        { $set: { allowResume: false, updatedAt: new Date() } }
      );
    console.log("Reset student allowResume to false (ready for fresh attempt).");
  } finally {
    await client.close();
  }
})().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

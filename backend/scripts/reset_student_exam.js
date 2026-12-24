/**
 * Reset exam attempt(s) and malpractice records for a specific student and testcode.
 * Matches both string and numeric IDs/testcodes.
 *
 * Usage (from backend/):
 *   node scripts/reset_student_exam.js <admissionNo|registerNo|username> <testcode> [--dry-run]
 *
 * Example:
 *   node scripts/reset_student_exam.js 113226032007 407101 --dry-run
 *   node scripts/reset_student_exam.js 113226032007 407101
 */

require("dotenv").config();
const { MongoClient } = require("mongodb");

const [studentId, testcode, flag] = process.argv.slice(2);
const dryRun = flag === "--dry-run";

if (!studentId || !testcode || studentId === "--help" || studentId === "-h") {
  console.log(
    "Usage: node scripts/reset_student_exam.js <admissionNo|registerNo|username> <testcode> [--dry-run]"
  );
  process.exit(studentId === "--help" || studentId === "-h" ? 0 : 1);
}

const asBoth = (v) => {
  const s = String(v).trim();
  const n = Number(s);
  return Number.isFinite(n) && s !== "" ? [s, n] : [s];
};

(async () => {
  const client = new MongoClient(process.env.MONGO_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME);

  try {
    const tcForms = asBoth(testcode);
    const sched = await db
      .collection("schedule")
      .findOne({ testcode: { $in: tcForms } });
    if (!sched) {
      throw new Error("Schedule not found for testcode: " + testcode);
    }

    const stuForms = asBoth(studentId);
    const student = await db.collection("students").findOne({
      $or: [
        { admissionNo: { $in: stuForms } },
        { registerNo: { $in: stuForms } },
        { username: { $in: stuForms } },
      ],
    });

    const idForms = student
      ? [
          ...new Set(
            [student.admissionNo, student.username, student.registerNo]
              .filter(Boolean)
              .flatMap(asBoth)
          ),
        ]
      : stuForms;
    const testIdForms = [sched._id, String(sched._id)];

    const exams = await db
      .collection("exam")
      .find(
        {
          testId: { $in: testIdForms },
          $or: [
            { admissionNo: { $in: idForms } },
            { registerNo: { $in: idForms } },
          ],
        },
        {
          projection: {
            _id: 1,
            admissionNo: 1,
            registerNo: 1,
            obtainedMarks: 1,
            result: 1,
          },
        }
      )
      .toArray();

    const examIds = exams.map((e) => e._id);
    const examIdForms = examIds.flatMap((id) => [id, String(id)]);
    const malFilter = {
      $or: [
        { admissionNo: { $in: idForms }, testId: { $in: testIdForms } },
        ...(examIdForms.length
          ? [
              { examId: { $in: examIdForms } },
              { exam_id: { $in: examIdForms } },
            ]
          : []),
      ],
    };

    const malCount = await db
      .collection("malpractice")
      .countDocuments(malFilter);

    console.log({
      studentFound: Boolean(student),
      name: student?.name || null,
      admissionNo: student?.admissionNo || null,
      registerNo: student?.registerNo || null,
      testcode: sched.testcode,
      exams: exams.length,
      malpractice: malCount,
    });

    if (dryRun) {
      console.log("[DRY RUN] No records were modified.");
      return;
    }

    if (malCount > 0) {
      const malRes = await db.collection("malpractice").deleteMany(malFilter);
      console.log("Deleted malpractice:", malRes.deletedCount);
    }

    if (examIds.length > 0) {
      const exRes = await db
        .collection("exam")
        .deleteMany({ _id: { $in: examIds } });
      console.log("Deleted exams:", exRes.deletedCount);
    }

    if (student) {
      await db
        .collection("students")
        .updateOne(
          { _id: student._id },
          { $set: { allowResume: false, updatedAt: new Date() } }
        );
      console.log("Reset allowResume: false");
    }

    console.log("Reset complete.");
  } finally {
    await client.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});

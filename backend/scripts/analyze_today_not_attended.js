/**
 * Comprehensive exam analytics for today (IST) or a given date:
 * - Overall summary (schedules, attendance, completion, malpractice, marks)
 * - Department-wise breakdown (assigned, attended, not attended, attendance %, submitted, in-progress, malpractice, avg/max marks)
 * - Schedule / TestCode-wise breakdown
 * - Optional --details list of not-attended and malpractice students
 *
 * Usage:
 *   node scripts/analyze_today_not_attended.js [--date YYYY-MM-DD] [--category university|normal|retest] [--all-dates] [--details]
 */

require("dotenv").config();
const { MongoClient } = require("mongodb");

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const valueFlags = new Set(["--date", "--category"]);
const getFlagValue = (name) => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")
    ? args[idx + 1].trim()
    : null;
};

if (flags.has("--help") || flags.has("-h")) {
  console.log(
    "Usage: node scripts/analyze_today_not_attended.js [--date YYYY-MM-DD] [--category university|normal|retest] [--all-dates] [--details]"
  );
  process.exit(0);
}

const getTodayIST = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

const targetDate = getFlagValue("--date") || getTodayIST();
const categoryFilter = getFlagValue("--category");
const allDates = flags.has("--all-dates");
const showDetails = flags.has("--details");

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
    };

    const schedules = await db
      .collection("schedule")
      .find(scheduleQuery)
      .sort({ startTime: 1 })
      .toArray();

    console.log(`Scope: ${allDates ? "ALL DATES" : `Date (IST) ${targetDate}`}`);
    if (categoryFilter) console.log(`Category: ${categoryFilter}`);
    console.log(`Matching schedules: ${schedules.length}\n`);

    if (schedules.length === 0) {
      return;
    }

    const scheduleIds = schedules.flatMap((s) => [s._id, String(s._id)]);
    const examAttempts = await db
      .collection("exam")
      .find(
        {
          $or: [
            { testId: { $in: scheduleIds } },
            { test_id: { $in: scheduleIds } },
          ],
        },
        {
          projection: {
            testId: 1,
            test_id: 1,
            admissionNo: 1,
            registerNo: 1,
            username: 1,
            status: 1,
            obtainedMarks: 1,
            totalMarks: 1,
            result: 1,
            malpractice: 1,
          },
        }
      )
      .toArray();

    const qIds = schedules.map((s) => s.questionSetId).filter(Boolean);
    const questionDocs = await db
      .collection("questions")
      .find({ _id: { $in: qIds } }, { projection: { questionCode: 1 } })
      .toArray();
    const qCodeMap = new Map(questionDocs.map((q) => [String(q._id), q.questionCode]));

    const attemptsByTestId = new Map();
    for (const ex of examAttempts) {
      const tid = String(ex.testId || ex.test_id);
      if (!attemptsByTestId.has(tid)) attemptsByTestId.set(tid, []);
      attemptsByTestId.get(tid).push(ex);
    }

    const deptStats = new Map();
    const scheduleRows = [];
    const malpracticeStudents = [];

    for (const sched of schedules) {
      const dept = String(sched.eligibility?.department || "Unknown").trim();
      const batch = String(sched.eligibility?.batch || "").trim();
      const section = String(sched.eligibility?.section || "").trim();
      const tid = String(sched._id);

      if (!deptStats.has(dept)) {
        deptStats.set(dept, {
          schedules: 0,
          assignedSet: new Set(),
          attendedSet: new Set(),
          submittedSet: new Set(),
          inProgressSet: new Set(),
          malpracticeSet: new Set(),
          marks: [],
        });
      }
      const stat = deptStats.get(dept);
      stat.schedules += 1;

      let assigned = Array.isArray(sched.eligibility?.admissionNo)
        ? sched.eligibility.admissionNo
            .map((a) => String(a || "").trim().toUpperCase())
            .filter(Boolean)
        : [];

      if (assigned.length === 0 && batch && dept) {
        const classStudents = await db
          .collection("students")
          .find(
            {
              batch,
              department: dept,
              ...(section && section.toUpperCase() !== "ALL" ? { section } : {}),
            },
            { projection: { admissionNo: 1, username: 1 } }
          )
          .toArray();
        assigned = classStudents
          .map((s) => String(s.admissionNo || s.username || "").trim().toUpperCase())
          .filter(Boolean);
      }

      const schedAttempts = attemptsByTestId.get(tid) || [];
      const attemptByAdm = new Map();
      for (const ex of schedAttempts) {
        for (const rawId of [ex.admissionNo, ex.registerNo, ex.username]) {
          const key = String(rawId || "").trim().toUpperCase();
          if (key) attemptByAdm.set(key, ex);
        }
      }

      let schedAttended = 0;
      let schedSubmitted = 0;
      let schedInProgress = 0;
      let schedMalpractice = 0;
      const schedMarks = [];

      for (const adm of assigned) {
        stat.assignedSet.add(adm);
        const ex = attemptByAdm.get(adm);
        if (ex) {
          schedAttended += 1;
          stat.attendedSet.add(adm);

          const isMal =
            ex.result === "Malpractice" || ex.malpractice?.status === true;
          if (isMal) {
            schedMalpractice += 1;
            stat.malpracticeSet.add(adm);
            malpracticeStudents.push({
              Department: dept,
              TestCode: sched.testcode || "-",
              AdmissionNo: adm,
              RegisterNo: ex.registerNo || "-",
            });
          } else if (ex.status === true) {
            schedInProgress += 1;
            stat.inProgressSet.add(adm);
          } else {
            schedSubmitted += 1;
            stat.submittedSet.add(adm);
            const m = Number(ex.obtainedMarks) || 0;
            schedMarks.push(m);
            stat.marks.push(m);
          }
        }
      }

      const schedAvg =
        schedMarks.length > 0
          ? (schedMarks.reduce((a, b) => a + b, 0) / schedMarks.length).toFixed(2)
          : "-";

      scheduleRows.push({
        Department: dept,
        Category: sched.category || "-",
        TestCode: sched.testcode || "-",
        QuestionCode: qCodeMap.get(String(sched.questionSetId)) || sched.questionCode || "-",
        Status: sched.status || "-",
        Assigned: assigned.length,
        Attended: schedAttended,
        "Not Attended": assigned.length - schedAttended,
        Submitted: schedSubmitted,
        "In Progress": schedInProgress,
        Malpractice: schedMalpractice,
        "Avg Marks": schedAvg,
      });
    }

    // Department-wise Summary
    const summaryRows = [];
    let totalAssigned = 0;
    let totalAttended = 0;
    let totalNotAttended = 0;
    let totalSubmitted = 0;
    let totalInProgress = 0;
    let totalMalpractice = 0;
    const allMarks = [];
    const allNotAttendedAdmissions = new Set();

    for (const [dept, stat] of [...deptStats.entries()].sort((a, b) =>
      a[0].localeCompare(b[0])
    )) {
      const assigned = stat.assignedSet.size;
      const attended = stat.attendedSet.size;
      const notAttended = assigned - attended;
      const submitted = stat.submittedSet.size;
      const inProgress = stat.inProgressSet.size;
      const malpractice = stat.malpracticeSet.size;
      const pct = assigned > 0 ? `${((attended / assigned) * 100).toFixed(1)}%` : "0.0%";
      const avg =
        stat.marks.length > 0
          ? (stat.marks.reduce((a, b) => a + b, 0) / stat.marks.length).toFixed(2)
          : "-";
      const max = stat.marks.length > 0 ? Math.max(...stat.marks) : "-";

      totalAssigned += assigned;
      totalAttended += attended;
      totalNotAttended += notAttended;
      totalSubmitted += submitted;
      totalInProgress += inProgress;
      totalMalpractice += malpractice;
      allMarks.push(...stat.marks);

      for (const adm of stat.assignedSet) {
        if (!stat.attendedSet.has(adm)) {
          allNotAttendedAdmissions.add(adm);
        }
      }

      summaryRows.push({
        Department: dept,
        Schedules: stat.schedules,
        Assigned: assigned,
        Attended: attended,
        "Not Attended": notAttended,
        "Att %": pct,
        Submitted: submitted,
        "In Prog": inProgress,
        Malpractice: malpractice,
        "Avg Marks": avg,
        "Max Marks": max,
      });
    }

    summaryRows.push({
      Department: "TOTAL",
      Schedules: schedules.length,
      Assigned: totalAssigned,
      Attended: totalAttended,
      "Not Attended": totalNotAttended,
      "Att %":
        totalAssigned > 0
          ? `${((totalAttended / totalAssigned) * 100).toFixed(1)}%`
          : "0.0%",
      Submitted: totalSubmitted,
      "In Prog": totalInProgress,
      Malpractice: totalMalpractice,
      "Avg Marks":
        allMarks.length > 0
          ? (allMarks.reduce((a, b) => a + b, 0) / allMarks.length).toFixed(2)
          : "-",
      "Max Marks": allMarks.length > 0 ? Math.max(...allMarks) : "-",
    });

    console.log("=== DEPARTMENT-WISE ANALYTICS ===");
    console.table(summaryRows);

    console.log("\n=== SCHEDULE / TEST-CODE BREAKDOWN ===");
    console.table(scheduleRows);

    if (allNotAttendedAdmissions.size > 0) {
      const studentDocs = await db
        .collection("students")
        .find(
          {
            $or: [
              { admissionNo: { $in: [...allNotAttendedAdmissions] } },
              { username: { $in: [...allNotAttendedAdmissions] } },
            ],
          },
          {
            projection: {
              _id: 0,
              name: 1,
              department: 1,
              section: 1,
              registerNo: 1,
              admissionNo: 1,
            },
          }
        )
        .sort({ department: 1, section: 1, registerNo: 1, admissionNo: 1 })
        .toArray();

      console.log(`\n=== NOT ATTENDED STUDENTS (${studentDocs.length}) ===`);
      console.table(studentDocs);
    }

    if (showDetails && malpracticeStudents.length > 0) {
      console.log(`\n=== MALPRACTICE STUDENTS (${malpracticeStudents.length}) ===`);
      console.table(malpracticeStudents);
    }
  } finally {
    await client.close();
  }
})().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});

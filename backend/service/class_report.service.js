

const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");
const { ObjectId } = require("mongodb");

const { getDB } = require("../config/db");
const { uploadToS3 } = require("./s3.service");
const { getSubjectDetails } = require("../utils/subjectHelper");
const { getMarksPerQuestion } = require("../utils/marksHelper");

const escapeRegex = (str) =>
  str ? String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";

/**
 * Find retest schedules linked to a set of University schedules (including next-day / cross-session retests).
 */
const fetchLinkedUniversityRetests = async (
  db,
  univSchedules,
  { batch, department, semester, academicYear, statusFilter = { $nin: ["Cancelled", "cancelled"] }, extraFilter = {} } = {},
) => {
  if (!Array.isArray(univSchedules) || univSchedules.length === 0) return [];
  const univIds = univSchedules.map((s) => s._id).filter(Boolean);
  const univQSetIds = univSchedules.map((s) => s.questionSetId).filter(Boolean);
  if (univIds.length === 0 && univQSetIds.length === 0) return [];

  const retestOr = [];
  if (univIds.length > 0) {
    retestOr.push({ parentScheduleId: { $in: univIds } });
  }
  if (univQSetIds.length > 0) {
    retestOr.push({ retestFor: "university", questionSetId: { $in: univQSetIds } });
    retestOr.push({ cie: { $in: [null, ""] }, questionSetId: { $in: univQSetIds } });
  }

  const filter = {
    category: { $regex: /^retest$/i },
    status: statusFilter,
    ...(batch ? { "eligibility.batch": { $regex: new RegExp(`^${escapeRegex(batch)}$`, "i") } } : {}),
    ...(department ? { "eligibility.department": { $regex: new RegExp(`^${escapeRegex(department)}$`, "i") } } : {}),
    ...(semester ? { "eligibility.semester": { $regex: new RegExp(`^${escapeRegex(semester)}$`, "i") } } : {}),
    ...(academicYear && academicYear !== "All" && academicYear !== "null"
      ? { "eligibility.academicYear": academicYear }
      : {}),
    $or: retestOr,
    ...extraFilter,
  };

  const retests = await db.collection("schedule").find(filter).toArray();
  const seen = new Set(univIds.map(String));
  return retests.filter((r) => !seen.has(String(r._id)));
};

const DEPARTMENT_SHORT_CODES = {
  "automobile engineering": "AUTO",
  "civil engineering": "CIVIL",
  "computer science and engineering": "CSE",
  "computer science and engineering (cyber security)": "CSE-CS",
  "computer science & engineering": "CSE",
  "electrical and electronics engineering": "EEE",
  "electronics and communication engineering": "ECE",
  "electronics and instrumentation engineering": "EIE",
  "mechanical engineering": "MECH",
  "artificial intelligence and data science": "AIDS",
  "information technology": "IT",
};

const getDepartmentShortCode = (dept) => {
  if (!dept) return "DEPT";
  const normalized = String(dept).trim().toLowerCase();
  if (DEPARTMENT_SHORT_CODES[normalized]) {
    return DEPARTMENT_SHORT_CODES[normalized];
  }
  for (const [key, val] of Object.entries(DEPARTMENT_SHORT_CODES)) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return val;
    }
  }
  return sanitizeForFilename(dept);
};

const getScheduleSessionIST = (schedule) => {
  if (!schedule?.startTime) return null;
  const dt = new Date(schedule.startTime);
  if (Number.isNaN(dt.getTime())) return null;
  const istHour = Number(
    dt.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    }),
  );
  return istHour < 12 ? "FN" : "AN";
};

const getScheduleDateIST = (schedule) => {
  if (schedule?.startTime) {
    const dt = new Date(schedule.startTime);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    }
  }
  if (schedule?.date) {
    return String(schedule.date).trim();
  }
  return null;
};

/**
 * Generate Class Examination Report PDF, upload to S3, and store in "result" collection
 */
const generateAndSaveClassReport = async ({
  batch,
  department,
  section,
  semester,
  category = "normal",
  cie = null,
  academicYear = null,
  session = null,
  date = null,
  triggeredTestId = null,
}) => {
  let browser = null;
  const db = getDB();

  try {
    const cleanBatch =
      batch && typeof batch === "string" && batch.trim() !== ""
        ? batch.trim()
        : null;
    const cleanDept =
      department && typeof department === "string" && department.trim() !== ""
        ? department.trim()
        : null;
    const cleanSec =
      section && typeof section === "string" && section.trim() !== ""
        ? section.trim()
        : null;
    const cleanSem =
      semester && typeof semester === "string"
        ? semester.trim().toLowerCase()
        : null;
    const cleanCategory =
      category && typeof category === "string" && category.trim() !== ""
        ? category.trim().toLowerCase()
        : "normal";

    const isUniversityReport = cleanCategory === "university";
    const filterSec =
      !isUniversityReport &&
      cleanSec &&
      cleanSec.toUpperCase() !== "ALL"
        ? cleanSec
        : null;

    const isCieReport =
      !isUniversityReport &&
      cie !== undefined &&
      cie !== null &&
      typeof cie === "string" &&
      cie.trim() !== "" &&
      !["n/a", "all", "none"].includes(cie.trim().toLowerCase());

    const cieValue = isCieReport ? cie.trim().toUpperCase() : null;
    const rawSession = session ? String(session).trim().toUpperCase() : "";
    const cleanSession = ["FN", "AN"].includes(rawSession) ? rawSession : null;
    const rawDate = date ? String(date).trim() : "";
    const cleanDate =
      isUniversityReport && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;

    // 1. Fetch student roster from "students" collection
    const studentFilter = {};
    if (cleanBatch) {
      studentFilter.batch = {
        $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
      };
    }
    if (cleanDept) {
      studentFilter.department = {
        $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
      };
    }
    if (filterSec) {
      studentFilter.section = {
        $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
      };
    }

    let studentRoster = await db
      .collection("students")
      .find(studentFilter)
      .project({
        _id: 0,
        admissionNo: 1,
        username: 1,
        registerNo: 1,
        name: 1,
      })
      .sort({
        name: 1,
      })
      .toArray();

    if (studentRoster.length === 0) {
      throw new Error("No students found for the given class filters.");
    }

    if (isUniversityReport) {
      studentRoster.sort((a, b) => {
        const regA = String(a.registerNo ?? "").trim();
        const regB = String(b.registerNo ?? "").trim();
        if (regA && !regB) return -1;
        if (!regA && regB) return 1;
        if (regA && regB) {
          return regA.localeCompare(regB, undefined, { numeric: true });
        }
        return String(a.admissionNo || "").localeCompare(
          String(b.admissionNo || ""),
          undefined,
          { numeric: true },
        );
      });
    }

    let useRegisterNo =
      isUniversityReport ||
      studentRoster.every(
        (student) => String(student.registerNo ?? "").trim().length > 0,
      );

    // 2. Fetch scheduled tests from "schedule" collection
    const scheduleFilter = {
      status: { $nin: ["Cancelled", "cancelled"] },
    };
    if (cleanBatch) {
      scheduleFilter["eligibility.batch"] = {
        $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
      };
    }
    if (cleanDept) {
      scheduleFilter["eligibility.department"] = {
        $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
      };
    }
    if (filterSec) {
      scheduleFilter["eligibility.section"] = {
        $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
      };
    }
    if (cleanSem) {
      scheduleFilter["eligibility.semester"] = {
        $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
      };
    }
    if (academicYear && academicYear !== "All" && academicYear !== "null") {
      scheduleFilter["eligibility.academicYear"] = academicYear;
    }

    if (isUniversityReport) {
      scheduleFilter.category = {
        $regex: /^university$/i,
      };
    } else if (isCieReport) {
      // Normal report with specific CIE: include all tests conducted under this CIE (normal & retest)
      const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieValue)}$`, "i");

      // Also find question sets associated with this CIE for this class to catch retests even without explicit cie field
      const normalCieTests = await db
        .collection("schedule")
        .find({
          status: { $nin: ["Cancelled", "cancelled"] },
          ...(cleanBatch
            ? {
                "eligibility.batch": {
                  $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
                },
              }
            : {}),
          ...(cleanDept
            ? {
                "eligibility.department": {
                  $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
                },
              }
            : {}),
          ...(cleanSec
            ? {
                "eligibility.section": {
                  $regex: new RegExp(`^${escapeRegex(cleanSec)}$`, "i"),
                },
              }
            : {}),
          cie: cieRegex,
        })
        .project({ questionSetId: 1 })
        .toArray();

      const relatedQSetIds = normalCieTests
        .map((t) => t.questionSetId)
        .filter(Boolean);

      scheduleFilter.$or = [
        {
          cie: cieRegex,
          category: { $in: ["normal", "retest", "Normal", "Retest"] },
        },
        ...(relatedQSetIds.length > 0
          ? [
              {
                category: { $in: ["retest", "Retest"] },
                questionSetId: { $in: relatedQSetIds },
              },
            ]
          : []),
      ];
    } else if (cleanCategory) {
      scheduleFilter.category = {
        $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i"),
      };
    }

    let scheduleTests = await db
      .collection("schedule")
      .find(scheduleFilter)
      .project({
        _id: 1,
        title: 1,
        questionCode: 1,
        questionSetId: 1,
        inchargeStaff: 1,
        status: 1,
        testcode: 1,
        date: 1,
        startTime: 1,
        endTime: 1,
        eligibility: 1,
        subjectCode: 1,
        subjectName: 1,
        category: 1,
        cie: 1,
      })
      .toArray();

    if (cleanDate) {
      scheduleTests = scheduleTests.filter(
        (t) => getScheduleDateIST(t) === cleanDate,
      );
    }

    if (cleanSession) {
      scheduleTests = scheduleTests.filter(
        (t) => getScheduleSessionIST(t) === cleanSession,
      );
    }

    const univScheduleTests = isUniversityReport ? [...scheduleTests] : scheduleTests;

    if (isUniversityReport && univScheduleTests.length > 0) {
      const linkedRetests = await fetchLinkedUniversityRetests(db, univScheduleTests, {
        batch: cleanBatch,
        department: cleanDept,
        semester: cleanSem,
        academicYear,
      });
      if (linkedRetests.length > 0) {
        scheduleTests = [...univScheduleTests, ...linkedRetests];
      }
    }

    if (scheduleTests.length === 0) {
      let notFoundMsg = "No tests found for the given filters.";
      if (isUniversityReport) {
        const parts = [cleanDate, cleanSession ? `${cleanSession} session` : null].filter(Boolean);
        notFoundMsg = parts.length > 0
          ? `No tests found for University examination (${parts.join(", ")}) with the given filters.`
          : "No tests found for University examination with the given filters.";
      } else if (isCieReport) {
        notFoundMsg = `No tests found for CIE ${cieValue} with the given filters.`;
      }
      throw new Error(notFoundMsg);
    }

    // Filter studentRoster to only students assigned in the matched schedule(s)
    const hasExplicitAdmissions = (t) =>
      Array.isArray(t.eligibility?.admissionNo) &&
      t.eligibility.admissionNo.length > 0;
    const allHaveExplicitAdmissions = scheduleTests.every(hasExplicitAdmissions);
    const univHaveExplicitAdmissions =
      isUniversityReport &&
      univScheduleTests.length > 0 &&
      univScheduleTests.every(hasExplicitAdmissions);
    const assignedAdmissionSet = new Set(
      scheduleTests.flatMap((t) =>
        (t.eligibility?.admissionNo || [])
          .map((a) => String(a || "").trim().toUpperCase())
          .filter(Boolean),
      ),
    );
    if (
      assignedAdmissionSet.size > 0 &&
      (univHaveExplicitAdmissions || allHaveExplicitAdmissions)
    ) {
      studentRoster = studentRoster.filter((s) => {
        const adm = String(s.admissionNo || "").trim().toUpperCase();
        const usr = String(s.username || "").trim().toUpperCase();
        return (
          (adm && assignedAdmissionSet.has(adm)) ||
          (usr && assignedAdmissionSet.has(usr))
        );
      });
      if (studentRoster.length === 0) {
        throw new Error("No assigned students found for the given filters.");
      }
      useRegisterNo =
        isUniversityReport ||
        studentRoster.every(
          (student) => String(student.registerNo ?? "").trim().length > 0,
        );
    }

    // Fetch question codes from questions collection to use as column headers (not testcode)
    const questionIdQuery = [];
    scheduleTests.forEach((t) => {
      if (t.questionSetId) {
        const str = t.questionSetId.toString();
        questionIdQuery.push(str);
        if (ObjectId.isValid(str)) {
          questionIdQuery.push(new ObjectId(str));
        }
      }
    });

    const questionDocs = await db
      .collection("questions")
      .find({ _id: { $in: questionIdQuery } })
      .project({ _id: 1, questionCode: 1, quesCode: 1, questioncode: 1, questions: 1 })
      .toArray();

    const questionCodeMap = new Map();
    const questionCountMap = new Map();
    questionDocs.forEach((q) => {
      const code = (
        q.questionCode ||
        q.quesCode ||
        q.questioncode ||
        ""
      )
        .toString()
        .trim();
      if (code) {
        questionCodeMap.set(q._id.toString(), code);
      }
      if (Array.isArray(q.questions) && q.questions.length > 0) {
        questionCountMap.set(q._id.toString(), q.questions.length);
      }
    });

    // Sort tests by question code (natural/numeric sorting)
    scheduleTests.sort((a, b) => {
      const qCodeA =
        questionCodeMap.get(a.questionSetId?.toString()) ||
        a.questionCode ||
        "";
      const qCodeB =
        questionCodeMap.get(b.questionSetId?.toString()) ||
        b.questionCode ||
        "";
      return qCodeA.localeCompare(qCodeB, undefined, { numeric: true });
    });

    const testColumns = scheduleTests.map((test, index) => {
      const qId = test.questionSetId ? test.questionSetId.toString() : "";
      const questionCode =
        questionCodeMap.get(qId) || test.questionCode;
      const label = questionCode || test.title || `Test-${index + 1}`;
      const questionCount = questionCountMap.get(qId) || 10;
      const marksPerQuestion = getMarksPerQuestion({
        category: test.category || cleanCategory,
        cie: test.cie || cieValue,
        retestFor: test.retestFor || (isUniversityReport ? "university" : null),
      });

      return {
        questionSetId: qId,
        label,
        testcode: test.testcode || null,
        maxMarks: questionCount * marksPerQuestion,
      };
    });

    // Deduplicate test columns by questionSetId (keep highest maxMarks if retest lacked cie)
    const uniqueColumnMap = new Map();
    for (const col of testColumns) {
      const existingCol = uniqueColumnMap.get(col.questionSetId);
      if (!existingCol) {
        uniqueColumnMap.set(col.questionSetId, col);
      } else {
        if (col.maxMarks > existingCol.maxMarks) {
          existingCol.maxMarks = col.maxMarks;
        }
        if (!existingCol.testcode && col.testcode) {
          existingCol.testcode = col.testcode;
        }
      }
    }
    const uniqueTestColumns = Array.from(uniqueColumnMap.values());

    // 3. Fetch student exam attempts
    const examFilter = {
      questionSetId: {
        $in: questionIdQuery,
      },
    };

    if (cleanBatch) {
      examFilter.batch = {
        $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
      };
    }
    if (cleanDept) {
      examFilter.department = {
        $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
      };
    }
    if (filterSec) {
      examFilter.section = {
        $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
      };
    }

    if (isUniversityReport) {
      examFilter.category = {
        $in: ["university", "retest", "University", "Retest"],
      };
    } else {
      // Normal report category includes both normal and retest student attempts
      examFilter.category = {
        $in: ["normal", "retest", "Normal", "Retest"],
      };
    }

    const scheduleTestCodeMap = new Map();
    scheduleTests.forEach((t) => {
      if (t?._id) {
        scheduleTestCodeMap.set(String(t._id), t.testcode || null);
      }
    });

    const examRecords = await db
      .collection("exam")
      .find(examFilter)
      .project({
        _id: 0,
        testId: 1,
        questionSetId: 1,
        admissionNo: 1,
        category: 1,
        obtainedMarks: 1,
        result: 1,
        malpractice: 1,
      })
      .toArray();

    const examMap = new Map();
    examRecords.forEach((record) => {
      if (!record.admissionNo) return;
      const admKey = String(record.admissionNo).trim().toUpperCase();
      if (!examMap.has(admKey)) {
        examMap.set(admKey, new Map());
      }
      const studentTests = examMap.get(admKey);
      const testKey = record.questionSetId ? record.questionSetId.toString() : "";
      if (!studentTests.has(testKey)) {
        studentTests.set(testKey, {});
      }
      const entry = studentTests.get(testKey);
      const recordCategory = (record.category || "")
        .toString()
        .trim()
        .toLowerCase();

      const recordTestCode = record.testId
        ? scheduleTestCodeMap.get(String(record.testId)) || null
        : null;

      const isRecordMalpractice =
        record.result === "Malpractice" || record.malpractice?.status === true;

      if (recordCategory === "retest") {
        if (isRecordMalpractice) {
          entry.retest = "Malpractice";
          entry.retestMalpractice = true;
          if (recordTestCode) entry.retestTestCode = recordTestCode;
        } else {
          const nextMarks = Number(record.obtainedMarks) || 0;
          const prevMarks =
            entry.retest === "Malpractice" ? 0 : entry.retest ?? -1;
          entry.retest = Math.max(prevMarks === -1 ? 0 : prevMarks, nextMarks);
          if (recordTestCode && (nextMarks >= prevMarks || !entry.retestTestCode)) {
            entry.retestTestCode = recordTestCode;
          }
        }
      } else {
        if (isRecordMalpractice) {
          entry.normal = "Malpractice";
          entry.normalMalpractice = true;
          if (recordTestCode) entry.normalTestCode = recordTestCode;
        } else {
          const nextMarks = Number(record.obtainedMarks) || 0;
          const prevMarks =
            entry.normal === "Malpractice" ? 0 : entry.normal ?? -1;
          entry.normal = Math.max(prevMarks === -1 ? 0 : prevMarks, nextMarks);
          if (recordTestCode && (nextMarks >= prevMarks || !entry.normalTestCode)) {
            entry.normalTestCode = recordTestCode;
          }
        }
      }
    });

    // 4. Generate HTML table headers and rows
    const extraHeaderCells =
      uniqueTestColumns
        .map(() => `<th>Test Code</th><th>Marks</th>`)
        .join("") + "<th>Total</th>";

    const maxTotalMarks =
      uniqueTestColumns.reduce((sum, col) => sum + (col.maxMarks || 10), 0) ||
      10;

    const rows = studentRoster
      .map((student, index) => {
        const admKey = String(student.admissionNo || "").trim().toUpperCase();
        const studentTests = examMap.get(admKey);
        let total = 0;
        let hasAttempt = false;

        const marksCells = uniqueTestColumns
          .map((col) => {
            const entry = studentTests
              ? studentTests.get(col.questionSetId)
              : undefined;
            let markDisplay = "AB";
            let studentTestCode = null;

            if (entry) {
              // Both University and Normal reports prefer retest marks if taken, otherwise normal/university marks
              if (entry.retest !== undefined) {
                if (entry.retestMalpractice || entry.retest === "Malpractice") {
                  markDisplay = "Malpractice";
                } else {
                  markDisplay = entry.retest;
                }
                studentTestCode = entry.retestTestCode || null;
                hasAttempt = true;
              } else if (entry.normal !== undefined) {
                if (entry.normalMalpractice || entry.normal === "Malpractice") {
                  markDisplay = "Malpractice";
                } else {
                  markDisplay = entry.normal;
                }
                studentTestCode = entry.normalTestCode || null;
                hasAttempt = true;
              }
            }

            const testCodeCell = `<td>${studentTestCode || "-"}</td>`;

            if (markDisplay === "Malpractice") {
              return `${testCodeCell}<td class="malpractice-cell"><span class="malpractice-badge">M</span></td>`;
            }

            if (markDisplay !== "AB") {
              total += Number(markDisplay) || 0;
            }

            return `${testCodeCell}<td>${markDisplay}</td>`;
          })
          .join("");

        const totalDisplay = hasAttempt ? `${total}/${maxTotalMarks}` : "AB";

        const studentIdCell = useRegisterNo
          ? String(student.registerNo ?? "").trim() || student.admissionNo || "-"
          : student.admissionNo || "-";

        return `
          <tr>
            <td>${index + 1}</td>
            <td>${studentIdCell}</td>
            <td class="name">${student.name || "-"}</td>
            ${marksCells}
            <td>${totalDisplay}</td>
          </tr>
        `;
      })
      .join("");

    // 5. Staff display lookup
    let staffValue = "-";
    if (scheduleTests.length > 0 && scheduleTests[0].inchargeStaff) {
      staffValue = scheduleTests[0].inchargeStaff;
    }
    if (staffValue && staffValue !== "-") {
      const staffDoc = await db.collection("staff").findOne({
        $or: [
          { username: staffValue },
          { email: staffValue },
          { name: staffValue },
        ],
      });
      if (staffDoc && staffDoc.name) {
        staffValue = staffDoc.name;
      }
    }

    // 6. Read HTML template & College Logo
    const templatePath = path.join(__dirname, "../html/examExport.html");
    const htmlTemplate = fs.readFileSync(templatePath, "utf8");

    const logoPath = path.join(__dirname, "../assets/logo.png");
    const logoBuffer = fs.readFileSync(logoPath);
    const logoData = `data:image/png;base64,${logoBuffer.toString("base64")}`;

    const batchValue = cleanBatch || "All";
    const departmentValue = cleanDept || "All";
    const sectionValue = isUniversityReport ? "All" : cleanSec || "All";
    let academicYearValue =
      (academicYear && academicYear !== "All" ? academicYear : null) ||
      scheduleTests.find((t) => t.eligibility?.academicYear)?.eligibility
        ?.academicYear ||
      null;
    if (!academicYearValue) {
      const ayDoc = await db
        .collection("admin_settings")
        .findOne({ type: "academic_year" });
      academicYearValue = ayDoc?.academicYear || "All";
    }

    const examDateSessionSet = new Set();
    scheduleTests.forEach((t) => {
      if (t.startTime) {
        const dt = new Date(t.startTime);
        if (!Number.isNaN(dt.getTime())) {
          const istDateStr = dt
            .toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" })
            .replace(/\//g, "-");
          const istHour = Number(
            dt.toLocaleString("en-US", {
              timeZone: "Asia/Kolkata",
              hour: "numeric",
              hour12: false,
            }),
          );
          const sessionLabel = istHour < 12 ? "FN" : "AN";
          examDateSessionSet.add(`${istDateStr} (${sessionLabel})`);
          return;
        }
      }
      if (t.date) {
        const parts = String(t.date).trim().split("-");
        if (parts.length === 3) {
          examDateSessionSet.add(`${parts[2]}-${parts[1]}-${parts[0]}`);
        } else {
          examDateSessionSet.add(String(t.date).trim());
        }
      }
    });
    const examDateSessionValue =
      examDateSessionSet.size > 0 ? [...examDateSessionSet].join(", ") : "-";
    const semesterValue = cleanSem
      ? cleanSem.charAt(0).toUpperCase() + cleanSem.slice(1)
      : "All";
    const cieDisplay = isCieReport
      ? `CIE ${cieValue}`
      : isUniversityReport
        ? "N/A"
        : "All";

    const reportTitle = isUniversityReport
      ? "English Department - University Examination Report"
      : "English Department - Examination Report";

    const examTypeLabel = isUniversityReport ? "Exam Type" : "CIE";
    const examTypeValue = isUniversityReport ? "University" : cieDisplay;
    const signLeftLabel = isUniversityReport
      ? "Internal Examiner's Signature"
      : "Staff's Signature";
    const signRightLabel = isUniversityReport
      ? "External Examiner's Signature"
      : "HOD's Signature";

    const defaultSub = getSubjectDetails(cleanSem);
    const subjectCode = (scheduleTests.length > 0 && scheduleTests[0].subjectCode) || defaultSub.subjectCode;
    const subjectName = (scheduleTests.length > 0 && scheduleTests[0].subjectName) || defaultSub.subjectName;

    const displayDepartment =
      isUniversityReport && cleanDept
        ? getDepartmentShortCode(departmentValue)
        : departmentValue;

    const compiledHtml = htmlTemplate
      .replace("{{LOGO}}", logoData)
      .replace("{{REPORT_TITLE}}", reportTitle)
      .replace("{{BATCH}}", batchValue)
      .replace("{{ACADEMIC_YEAR}}", academicYearValue)
      .replace("{{DEPARTMENT}}", displayDepartment)
      .replace("{{SECTION}}", sectionValue)
      .replace("{{SEMESTER}}", semesterValue)
      .replace("{{STUDENT_ID_HEADER}}", useRegisterNo ? "Register No" : "Admission No")
      .replace("{{SUBJECT_CODE}}", subjectCode)
      .replace("{{SUBJECT_NAME}}", subjectName)
      .replace("{{EXAM_TYPE_LABEL}}", examTypeLabel)
      .replace("{{EXAM_TYPE_VALUE}}", examTypeValue)
      .replace("{{EXAM_DATE_SESSION}}", examDateSessionValue)
      .replace("{{CIE}}", cieDisplay)
      .replace("{{STAFF}}", staffValue)
      .replace("{{MARKS_HEADERS}}", extraHeaderCells)
      .replace("{{ROWS}}", rows)
      .replace("{{TOTAL_STUDENTS}}", studentRoster.length)
      .replace("{{SIGN_LEFT_LABEL}}", signLeftLabel)
      .replace("{{SIGN_RIGHT_LABEL}}", signRightLabel);

    // 7. Launch Puppeteer and generate PDF
    const resolveExecutablePath = () => {
      if (process.env.PUPPETEER_EXECUTABLE_PATH) {
        return process.env.PUPPETEER_EXECUTABLE_PATH;
      }
      try {
        const bundled = puppeteer.executablePath();
        if (bundled && fs.existsSync(bundled)) return bundled;
      } catch (_) {}
      const candidates = [
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
      ];
      return candidates.find((p) => fs.existsSync(p));
    };

    const executablePath = resolveExecutablePath();
    browser = await puppeteer.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: "new",
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
      ],
    });
    const page = await browser.newPage();
    await page.setContent(compiledHtml, { waitUntil: "networkidle0" });

    const pdf = await page.pdf({
      format: "A4",
      landscape: false,
      printBackground: true,
      margin: {
        top: "15mm",
        bottom: "15mm",
        left: "10mm",
        right: "10mm",
      },
    });

    await browser.close();
    browser = null;

    // 8. Upload to S3 with structured subfolder hierarchy and short dept code:
    // reports/<category>/<batch>/<deptShort>/Sec-<section>/
    const deptShort = getDepartmentShortCode(departmentValue);

    const subfolderPath = isUniversityReport
      ? ["reports", "university", batchValue, deptShort].join("/")
      : [
          "reports",
          (cleanCategory || "exam").toLowerCase(),
          batchValue,
          deptShort,
          `Sec-${sectionValue}`,
        ].join("/");

    // Fixed CIE-specific filename: All 4 tests of the same CIE update the exact same file path
    const dateSuffix = cleanDate ? `-${cleanDate}` : "";
    const sessionSuffix = cleanSession ? `-${cleanSession}` : "";
    const stableFilename = isUniversityReport
      ? `University${dateSuffix}${sessionSuffix}.pdf`
      : isCieReport
        ? `CIE-${cieValue}${sessionSuffix}.pdf`
        : `Exam-Report${sessionSuffix}.pdf`;

    const uploadResult = await uploadToS3(
      {
        buffer: pdf,
        filename: stableFilename,
        mimeType: "application/pdf",
      },
      subfolderPath
    );

    // 9. Store / Upsert in "result" collection
    const storedSection = isUniversityReport ? "ALL" : cleanSec;
    const storedSession = cleanSession || "ALL";
    const storedDate = isUniversityReport ? cleanDate || "ALL" : "ALL";
    const sessionClause = cleanSession
      ? { session: cleanSession }
      : {
          $or: [
            { session: "ALL" },
            { session: null },
            { session: { $exists: false } },
          ],
        };
    const dateClause = cleanDate
      ? { date: cleanDate }
      : {
          $or: [
            { date: "ALL" },
            { date: null },
            { date: { $exists: false } },
          ],
        };
    const filter = {
      batch: { $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i") },
      department: { $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i") },
      section: { $regex: new RegExp(`^${escapeRegex(storedSection)}$`, "i") },
      category: { $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i") },
      ...(isUniversityReport ? { $and: [sessionClause, dateClause] } : sessionClause),
    };

    if (cleanSem) {
      filter.semester = {
        $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
      };
    }
    if (isCieReport && cieValue) {
      filter.cie = cieValue;
    }

    const now = new Date();
    const resultDocument = {
      batch: cleanBatch,
      department: cleanDept,
      section: storedSection,
      semester: cleanSem,
      session: storedSession,
      ...(isUniversityReport ? { date: storedDate } : {}),
      subjectCode,
      subjectName,
      category: cleanCategory,
      cie: isCieReport ? cieValue : null,
      academicYear: academicYearValue,
      url: uploadResult.url,
      key: uploadResult.key,
      filename: stableFilename,
      totalStudents: studentRoster.length,
      staff: staffValue,
      testCount: uniqueTestColumns.length,
      scheduleCount: scheduleTests.length,
      scheduleIds: scheduleTests.map((t) => String(t._id)),
      lastUpdatedTestId: triggeredTestId ? String(triggeredTestId) : null,
      updatedAt: now,
    };

    await db.collection("result").updateOne(
      filter,
      {
        $set: resultDocument,
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    console.log(
      `[CLASS REPORT] Saved to result collection: ${cleanDept} Sec-${cleanSec} ${cleanCategory} ${cieValue || ""} (${uploadResult.url})`
    );

    return {
      ...resultDocument,
      pdfBase64: pdf.toString("base64"),
    };
  } catch (err) {
    if (browser) {
      await browser.close().catch(() => {});
    }
    throw err;
  }
};

/**
 * Convenience helper to generate class report from a schedule test
 */
const generateAndSaveClassReportForSchedule = async (scheduleOrId) => {
  const db = getDB();
  let schedule = scheduleOrId;

  if (typeof scheduleOrId === "string" || scheduleOrId instanceof ObjectId) {
    schedule = await db.collection("schedule").findOne({
      _id: new ObjectId(scheduleOrId),
    });
  }

  if (!schedule) {
    console.warn(`[CLASS REPORT] Schedule not found: ${scheduleOrId}`);
    return null;
  }

  const batch = schedule.eligibility?.batch;
  const department = schedule.eligibility?.department;
  const section = schedule.eligibility?.section;
  const semester = schedule.eligibility?.semester;
  const academicYear = schedule.eligibility?.academicYear;
  const rawCategory = (schedule.category || "normal").toLowerCase();
  let category = rawCategory === "university" ? "university" : "normal";
  let cie = schedule.cie || null;
  let reportBatch = batch;
  let reportDept = department;
  let reportSection = section;
  let reportSem = semester;
  let reportAcadYear = academicYear;
  let reportDate = rawCategory === "university" ? getScheduleDateIST(schedule) : null;
  let reportSession = rawCategory === "university" ? getScheduleSessionIST(schedule) : null;

  // If this is a retest without explicit cie, infer CIE or parent University schedule
  if (!cie && rawCategory === "retest" && schedule.questionSetId) {
    if (schedule.retestFor !== "university" && !schedule.parentScheduleId) {
      const normalMatch = await db.collection("schedule").findOne({
        questionSetId: schedule.questionSetId,
        cie: { $in: ["I", "II", "III", "i", "ii", "iii"] },
        status: { $nin: ["Cancelled", "cancelled"] },
      });
      if (normalMatch?.cie) {
        cie = String(normalMatch.cie).trim().toUpperCase();
      }
    }

    if (!cie) {
      let parentUniv = null;
      if (schedule.parentScheduleId) {
        parentUniv = await db.collection("schedule").findOne({
          _id: new ObjectId(String(schedule.parentScheduleId)),
          status: { $nin: ["Cancelled", "cancelled"] },
        });
      }
      if (!parentUniv) {
        parentUniv = await db.collection("schedule").findOne(
          {
            questionSetId: schedule.questionSetId,
            ...(batch ? { "eligibility.batch": { $regex: new RegExp(`^${escapeRegex(batch)}$`, "i") } } : {}),
            ...(department ? { "eligibility.department": { $regex: new RegExp(`^${escapeRegex(department)}$`, "i") } } : {}),
            category: { $regex: /^university$/i },
            status: { $nin: ["Cancelled", "cancelled"] },
          },
          { sort: { createdAt: -1 } }
        );
      }
      if (parentUniv) {
        category = "university";
        reportBatch = parentUniv.eligibility?.batch || batch;
        reportDept = parentUniv.eligibility?.department || department;
        reportSection = parentUniv.eligibility?.section || "ALL";
        reportSem = parentUniv.eligibility?.semester || semester;
        reportAcadYear = parentUniv.eligibility?.academicYear || academicYear;
        reportDate = getScheduleDateIST(parentUniv);
        reportSession = getScheduleSessionIST(parentUniv);
      }
    }
  }

  if (!reportBatch || !reportDept || !reportSection) {
    console.warn(
      `[CLASS REPORT] Incomplete eligibility in schedule ${schedule._id}`
    );
    return null;
  }

  return await generateAndSaveClassReport({
    batch: reportBatch,
    department: reportDept,
    section: reportSection,
    semester: reportSem,
    category,
    cie,
    academicYear: reportAcadYear,
    ...(category === "university" ? { date: reportDate, session: reportSession } : {}),
    triggeredTestId: schedule._id,
  });
};

/**
 * Query existing class report from "result" collection
 */
const getStoredClassReport = async ({
  batch,
  department,
  section,
  semester,
  category,
  cie,
  session = null,
  date = null,
}) => {
  const db = getDB();

  const cleanBatch = batch ? String(batch).trim() : "";
  const cleanDept = department ? String(department).trim() : "";
  const cleanSec = section ? String(section).trim() : "";
  const cleanSem = semester ? String(semester).trim().toLowerCase() : "";
  const cleanCategory = category ? String(category).trim().toLowerCase() : "normal";
  const rawSession = session ? String(session).trim().toUpperCase() : "";
  const cleanSession = ["FN", "AN"].includes(rawSession) ? rawSession : null;
  const isUniversity = cleanCategory === "university";
  const rawDate = date ? String(date).trim() : "";
  const cleanDate =
    isUniversity && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;

  const effectiveSec = isUniversity ? "ALL" : cleanSec;
  const isCie =
    !isUniversity &&
    cie &&
    typeof cie === "string" &&
    cie.trim() &&
    !["n/a", "all", "none"].includes(cie.trim().toLowerCase());
  const cieVal = isCie ? cie.trim().toUpperCase() : null;

  const sessionClause = cleanSession
    ? { session: cleanSession }
    : {
        $or: [
          { session: "ALL" },
          { session: null },
          { session: { $exists: false } },
        ],
      };
  const dateClause = cleanDate
    ? { date: cleanDate }
    : {
        $or: [
          { date: "ALL" },
          { date: null },
          { date: { $exists: false } },
        ],
      };

  const query = {
    batch: { $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i") },
    department: { $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i") },
    section: { $regex: new RegExp(`^${escapeRegex(effectiveSec)}$`, "i") },
    category: { $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i") },
    ...(isUniversity ? { $and: [sessionClause, dateClause] } : sessionClause),
  };

  if (cleanSem) {
    query.semester = { $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i") };
  }

  if (isCie && cieVal) {
    query.cie = cieVal;
  }

  return await db.collection("result").findOne(query);
};

/**
 * Count available tests scheduled for a class to determine if stored report cache is stale
 */
const countAvailableTestsForClass = async ({
  batch,
  department,
  section,
  semester,
  category = "normal",
  cie = null,
  academicYear = null,
  session = null,
  date = null,
}) => {
  const db = getDB();
  const rawSession = session ? String(session).trim().toUpperCase() : "";
  const cleanSession = ["FN", "AN"].includes(rawSession) ? rawSession : null;
  const rawDate = date ? String(date).trim() : "";
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const cleanBatch = batch && typeof batch === "string" ? batch.trim() : null;
  const cleanDept =
    department && typeof department === "string" ? department.trim() : null;
  const cleanSec =
    section && typeof section === "string" ? section.trim() : null;
  const cleanSem =
    semester && typeof semester === "string"
      ? semester.trim().toLowerCase()
      : null;
  const cleanCategory =
    category && typeof category === "string"
      ? category.trim().toLowerCase()
      : "normal";
  const isUniv = cleanCategory === "university";
  const filterSec =
    !isUniv && cleanSec && cleanSec.toUpperCase() !== "ALL" ? cleanSec : null;
  const isCie =
    !isUniv &&
    cie &&
    typeof cie === "string" &&
    !["n/a", "all", "none"].includes(cie.trim().toLowerCase());
  const cieVal = isCie ? cie.trim().toUpperCase() : null;

  const scheduleFilter = {
    status: { $nin: ["Cancelled", "cancelled"] },
  };
  if (cleanBatch) {
    scheduleFilter["eligibility.batch"] = {
      $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
    };
  }
  if (cleanDept) {
    scheduleFilter["eligibility.department"] = {
      $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
    };
  }
  if (filterSec) {
    scheduleFilter["eligibility.section"] = {
      $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
    };
  }
  if (cleanSem) {
    scheduleFilter["eligibility.semester"] = {
      $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
    };
  }
  if (academicYear && academicYear !== "All" && academicYear !== "null") {
    scheduleFilter["eligibility.academicYear"] = academicYear;
  }

  if (isUniv) {
    scheduleFilter.category = { $regex: /^university$/i };
  } else if (isCie) {
    const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieVal)}$`, "i");

    // Also find question sets associated with this CIE for this class to catch retests
    const normalCieTests = await db
      .collection("schedule")
      .find({
        status: { $nin: ["Cancelled", "cancelled"] },
        ...(cleanBatch
          ? {
              "eligibility.batch": {
                $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
              },
            }
          : {}),
        cie: cieRegex,
      })
      .project({ questionSetId: 1 })
      .toArray();

    const relatedQSetIds = normalCieTests
      .map((t) => t.questionSetId)
      .filter(Boolean);

    scheduleFilter.$or = [
      {
        cie: cieRegex,
        category: { $in: ["normal", "retest", "Normal", "Retest"] },
      },
      ...(relatedQSetIds.length > 0
        ? [
            {
              category: { $in: ["retest", "Retest"] },
              questionSetId: { $in: relatedQSetIds },
            },
          ]
        : []),
    ];
  } else if (cleanCategory) {
    scheduleFilter.category = {
      $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i"),
    };
  }

  const tests = await db
    .collection("schedule")
    .find(scheduleFilter)
    .project({ _id: 1, questionSetId: 1, startTime: 1, date: 1 })
    .toArray();
  let filteredTests = tests;
  if (isUniv && cleanDate) {
    filteredTests = filteredTests.filter(
      (t) => getScheduleDateIST(t) === cleanDate,
    );
  }
  if (cleanSession) {
    filteredTests = filteredTests.filter(
      (t) => getScheduleSessionIST(t) === cleanSession,
    );
  }

  return filteredTests.length;
};

/**
 * Check if any test was assigned, scheduled, or student exam submitted after saved result timestamp
 */
const checkNewTestAssignedAfterReport = async ({
  batch,
  department,
  section,
  semester,
  category = "normal",
  cie = null,
  academicYear = null,
  reportUpdatedAt = null,
}) => {
  if (!reportUpdatedAt) return true;

  const db = getDB();
  const cleanBatch = batch && typeof batch === "string" ? batch.trim() : null;
  const cleanDept =
    department && typeof department === "string" ? department.trim() : null;
  const cleanSec =
    section && typeof section === "string" ? section.trim() : null;
  const cleanSem =
    semester && typeof semester === "string"
      ? semester.trim().toLowerCase()
      : null;
  const cleanCategory =
    category && typeof category === "string"
      ? category.trim().toLowerCase()
      : "normal";
  const isUniv = cleanCategory === "university";
  const filterSec =
    !isUniv && cleanSec && cleanSec.toUpperCase() !== "ALL" ? cleanSec : null;
  const isCie =
    !isUniv &&
    cie &&
    typeof cie === "string" &&
    !["n/a", "all", "none"].includes(cie.trim().toLowerCase());
  const cieVal = isCie ? cie.trim().toUpperCase() : null;

  const scheduleFilter = {
    status: { $nin: ["Cancelled", "cancelled"] },
  };
  if (cleanBatch) {
    scheduleFilter["eligibility.batch"] = {
      $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
    };
  }
  if (cleanDept) {
    scheduleFilter["eligibility.department"] = {
      $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
    };
  }
  if (filterSec) {
    scheduleFilter["eligibility.section"] = {
      $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
    };
  }
  if (cleanSem) {
    scheduleFilter["eligibility.semester"] = {
      $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
    };
  }
  if (academicYear && academicYear !== "All" && academicYear !== "null") {
    scheduleFilter["eligibility.academicYear"] = academicYear;
  }

  if (isUniv) {
    scheduleFilter.$or = [
      { category: { $regex: /^university$/i } },
      {
        category: { $regex: /^retest$/i },
        $or: [{ retestFor: "university" }, { cie: { $in: [null, ""] } }],
      },
    ];
  } else if (isCie) {
    const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieVal)}$`, "i");

    // Also find question sets associated with this CIE for this class to catch retests
    const normalCieTests = await db
      .collection("schedule")
      .find({
        status: { $nin: ["Cancelled", "cancelled"] },
        ...(cleanBatch
          ? {
              "eligibility.batch": {
                $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
              },
            }
          : {}),
        cie: cieRegex,
      })
      .project({ questionSetId: 1 })
      .toArray();

    const relatedQSetIds = normalCieTests
      .map((t) => t.questionSetId)
      .filter(Boolean);

    scheduleFilter.$or = [
      {
        cie: cieRegex,
        category: { $in: ["normal", "retest", "Normal", "Retest"] },
      },
      ...(relatedQSetIds.length > 0
        ? [
            {
              category: { $in: ["retest", "Retest"] },
              questionSetId: { $in: relatedQSetIds },
            },
          ]
        : []),
    ];
  } else if (cleanCategory) {
    scheduleFilter.category = {
      $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i"),
    };
  }

  const savedDate = new Date(reportUpdatedAt);
  const timeConditions = [
    { createdAt: { $gt: savedDate } },
    { updatedAt: { $gt: savedDate } },
  ];

  try {
    const idGt = ObjectId.createFromTime(Math.floor(savedDate.getTime() / 1000));
    timeConditions.push({ _id: { $gt: idGt } });
  } catch (e) {}

  // 1. Check if any test (or retest for this CIE) was scheduled/assigned after savedDate
  const newSchedule = await db.collection("schedule").findOne({
    ...scheduleFilter,
    $or: timeConditions,
  });

  if (newSchedule) {
    return true;
  }

  // 2. Check if any student submitted exam attempt after savedDate
  const examFilter = {
    $or: [
      { submittedAt: { $gt: savedDate } },
      { updatedAt: { $gt: savedDate } },
    ],
  };
  if (cleanBatch) {
    examFilter.batch = { $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i") };
  }
  if (cleanDept) {
    examFilter.department = { $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i") };
  }
  if (filterSec) {
    examFilter.section = { $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i") };
  }

  const newExamSubmission = await db.collection("exam").findOne(examFilter);
  if (newExamSubmission) {
    return true;
  }

  return false;
};

/**
 * Check if any scheduled exam or active student attempt is currently ongoing (not completed) for this class
 */
const isAnyExamOngoingForClass = async ({
  batch,
  department,
  section,
  semester,
  category = "normal",
  cie = null,
  academicYear = null,
}) => {
  const db = getDB();

  const cleanBatch = batch && typeof batch === "string" ? batch.trim() : null;
  const cleanDept =
    department && typeof department === "string" ? department.trim() : null;
  const cleanSec =
    section && typeof section === "string" ? section.trim() : null;
  const cleanSem =
    semester && typeof semester === "string"
      ? semester.trim().toLowerCase()
      : null;
  const cleanCategory =
    category && typeof category === "string"
      ? category.trim().toLowerCase()
      : "normal";

  const isUniv = cleanCategory === "university";
  const filterSec =
    !isUniv && cleanSec && cleanSec.toUpperCase() !== "ALL" ? cleanSec : null;
  const isCie =
    !isUniv &&
    cie &&
    typeof cie === "string" &&
    !["n/a", "all", "none"].includes(cie.trim().toLowerCase());
  const cieVal = isCie ? cie.trim().toUpperCase() : null;

  // 1. Any scheduled test that is NOT Completed and NOT Cancelled is ongoing/not complete
  const scheduleFilter = {
    status: {
      $nin: [
        "Cancelled",
        "cancelled",
        "CANCELLED",
        "Completed",
        "completed",
        "COMPLETED",
      ],
    },
  };

  if (cleanBatch) {
    scheduleFilter["eligibility.batch"] = {
      $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
    };
  }
  if (cleanDept) {
    scheduleFilter["eligibility.department"] = {
      $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
    };
  }
  if (filterSec) {
    scheduleFilter["eligibility.section"] = {
      $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
    };
  }
  if (cleanSem) {
    scheduleFilter["eligibility.semester"] = {
      $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
    };
  }
  if (academicYear && academicYear !== "All" && academicYear !== "null") {
    scheduleFilter["eligibility.academicYear"] = academicYear;
  }

  if (isUniv) {
    scheduleFilter.$or = [
      { category: { $regex: /^university$/i } },
      {
        category: { $regex: /^retest$/i },
        $or: [{ retestFor: "university" }, { cie: { $in: [null, ""] } }],
      },
    ];
  } else if (isCie) {
    const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieVal)}$`, "i");

    const normalCieTests = await db
      .collection("schedule")
      .find({
        status: { $nin: ["Cancelled", "cancelled"] },
        ...(cleanBatch
          ? {
              "eligibility.batch": {
                $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
              },
            }
          : {}),
        cie: cieRegex,
      })
      .project({ questionSetId: 1 })
      .toArray();

    const relatedQSetIds = normalCieTests
      .map((t) => t.questionSetId)
      .filter(Boolean);

    scheduleFilter.$or = [
      {
        cie: cieRegex,
        category: { $in: ["normal", "retest", "Normal", "Retest"] },
      },
      ...(relatedQSetIds.length > 0
        ? [
            {
              category: { $in: ["retest", "Retest"] },
              questionSetId: { $in: relatedQSetIds },
            },
          ]
        : []),
    ];
  } else if (cleanCategory) {
    scheduleFilter.category = {
      $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i"),
    };
  }

  const ongoingSchedule = await db
    .collection("schedule")
    .findOne(scheduleFilter);

  if (ongoingSchedule) {
    return true;
  }

  // 2. Check exam collection for any active attempt (status: true) for this class
  const activeExamFilter = {
    status: true,
  };

  if (cleanBatch) {
    activeExamFilter.batch = {
      $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
    };
  }
  if (cleanDept) {
    activeExamFilter.department = {
      $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
    };
  }
  if (filterSec) {
    activeExamFilter.section = {
      $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
    };
  }
  if (isUniv) {
    activeExamFilter.category = { $regex: /^university$/i };
  } else if (isCie) {
    const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieVal)}$`, "i");
    activeExamFilter.cie = cieRegex;
  }

  const ongoingAttempt = await db.collection("exam").findOne(activeExamFilter);
  if (ongoingAttempt) {
    return true;
  }

  return false;
};

/**
 * Check if there is any completed test for this class that is not recorded in the stored report,
 * or if any completed test or student submission was updated after the report was generated.
 */
const hasUnrecordedCompleteTest = async ({
  batch,
  department,
  section,
  semester,
  category = "normal",
  cie = null,
  academicYear = null,
  storedReport = null,
}) => {
  if (!storedReport) return false;
  const reportUpdatedAt = storedReport.updatedAt || storedReport.createdAt;
  if (!reportUpdatedAt) return true;

  const db = getDB();
  const cleanBatch = batch && typeof batch === "string" ? batch.trim() : null;
  const cleanDept =
    department && typeof department === "string" ? department.trim() : null;
  const cleanSec =
    section && typeof section === "string" ? section.trim() : null;
  const cleanSem =
    semester && typeof semester === "string"
      ? semester.trim().toLowerCase()
      : null;
  const cleanCategory =
    category && typeof category === "string"
      ? category.trim().toLowerCase()
      : "normal";

  const isUniv = cleanCategory === "university";
  const filterSec =
    !isUniv && cleanSec && cleanSec.toUpperCase() !== "ALL" ? cleanSec : null;
  const isCie =
    !isUniv &&
    cie &&
    typeof cie === "string" &&
    !["n/a", "all", "none"].includes(cie.trim().toLowerCase());
  const cieVal = isCie ? cie.trim().toUpperCase() : null;

  const completedFilter = {
    status: { $in: ["Completed", "completed", "COMPLETED"] },
  };

  if (cleanBatch) {
    completedFilter["eligibility.batch"] = {
      $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
    };
  }
  if (cleanDept) {
    completedFilter["eligibility.department"] = {
      $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i"),
    };
  }
  if (filterSec) {
    completedFilter["eligibility.section"] = {
      $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i"),
    };
  }
  if (cleanSem) {
    completedFilter["eligibility.semester"] = {
      $regex: new RegExp(`^${escapeRegex(cleanSem)}$`, "i"),
    };
  }
  if (academicYear && academicYear !== "All" && academicYear !== "null") {
    completedFilter["eligibility.academicYear"] = academicYear;
  }

  if (isUniv) {
    completedFilter.$or = [
      { category: { $regex: /^university$/i } },
      {
        category: { $regex: /^retest$/i },
        $or: [{ retestFor: "university" }, { cie: { $in: [null, ""] } }],
      },
    ];
  } else if (isCie) {
    const cieRegex = new RegExp(`^(CIE[\\s-]*)?${escapeRegex(cieVal)}$`, "i");
    const normalCieTests = await db
      .collection("schedule")
      .find({
        status: { $nin: ["Cancelled", "cancelled"] },
        ...(cleanBatch
          ? {
              "eligibility.batch": {
                $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i"),
              },
            }
          : {}),
        cie: cieRegex,
      })
      .project({ questionSetId: 1 })
      .toArray();

    const relatedQSetIds = normalCieTests
      .map((t) => t.questionSetId)
      .filter(Boolean);

    completedFilter.$or = [
      {
        cie: cieRegex,
        category: { $in: ["normal", "retest", "Normal", "Retest"] },
      },
      ...(relatedQSetIds.length > 0
        ? [
            {
              category: { $in: ["retest", "Retest"] },
              questionSetId: { $in: relatedQSetIds },
            },
          ]
        : []),
    ];
  } else if (cleanCategory) {
    completedFilter.category = {
      $regex: new RegExp(`^${escapeRegex(cleanCategory)}$`, "i"),
    };
  }

  // 1. Fetch all completed schedules for this class
  const completedSchedules = await db
    .collection("schedule")
    .find(completedFilter)
    .toArray();

  if (completedSchedules.length === 0) {
    return false;
  }

  // 2. Check if any completed schedule ID is missing from storedReport.scheduleIds
  if (storedReport.scheduleIds && Array.isArray(storedReport.scheduleIds)) {
    const recordedIds = new Set(
      storedReport.scheduleIds.map((id) => String(id))
    );
    const hasUnrecordedId = completedSchedules.some(
      (s) => !recordedIds.has(String(s._id))
    );
    if (hasUnrecordedId) {
      return true;
    }
  } else {
    // Legacy report without scheduleIds array: check count
    const baseline =
      storedReport.scheduleCount !== undefined && storedReport.scheduleCount !== null
        ? storedReport.scheduleCount
        : storedReport.testCount || 0;
    if (completedSchedules.length > baseline) {
      return true;
    }
  }

  // 3. Check if any completed schedule was completed or updated after the report was saved
  const reportDate = new Date(reportUpdatedAt);
  const hasScheduleUpdatedAfter = completedSchedules.some((s) => {
    const d = s.updatedAt || s.createdAt || s.endTime;
    return d && new Date(d) > reportDate;
  });
  if (hasScheduleUpdatedAfter) {
    return true;
  }

  // 4. Check if any student exam attempt was submitted or updated after the report was saved
  const examFilter = {
    $or: [
      { submittedAt: { $gt: reportDate } },
      { updatedAt: { $gt: reportDate } },
    ],
  };
  if (cleanBatch) {
    examFilter.batch = { $regex: new RegExp(`^${escapeRegex(cleanBatch)}$`, "i") };
  }
  if (cleanDept) {
    examFilter.department = { $regex: new RegExp(`^${escapeRegex(cleanDept)}$`, "i") };
  }
  if (filterSec) {
    examFilter.section = { $regex: new RegExp(`^${escapeRegex(filterSec)}$`, "i") };
  }
  const recentSubmission = await db.collection("exam").findOne(examFilter);
  if (recentSubmission) {
    return true;
  }

  return false;
};

module.exports = {
  generateAndSaveClassReport,
  generateAndSaveClassReportForSchedule,
  getStoredClassReport,
  countAvailableTestsForClass,
  checkNewTestAssignedAfterReport,
  isAnyExamOngoingForClass,
  hasUnrecordedCompleteTest,
};




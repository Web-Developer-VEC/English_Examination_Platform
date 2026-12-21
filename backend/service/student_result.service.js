const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const { ObjectId } = require("mongodb");
const { getDB } = require("../config/db");
const { getSubjectDetails } = require("../utils/subjectHelper");
const { getMarksPerQuestion } = require("../utils/marksHelper");

// IMPORT YOUR EMAIL SERVICE HERE
const { sendExamPDFEmail } = require("./report_mail.service");

// ============================================================
// HTML ESCAPE
// ============================================================

const escapeHtml = (value) => {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

// ============================================================
// GET OPTION LETTER
// ============================================================

const getOptionLetter = (options, answer) => {
  if (!options || !answer) {
    return "";
  }

  const normalizedAnswer = String(answer).trim().toLowerCase();

  for (const [letter, text] of Object.entries(options)) {
    if (String(text).trim().toLowerCase() === normalizedAnswer) {
      return letter;
    }
  }

  return "";
};

// ============================================================
// FORMAT DATE
// ============================================================

const formatDate = (date) => {
  if (!date) {
    return "-";
  }

  const parsedDate = new Date(date);

  if (isNaN(parsedDate.getTime())) {
    return "-";
  }

  return parsedDate.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",

    day: "2-digit",

    month: "2-digit",

    year: "numeric",

    hour: "2-digit",

    minute: "2-digit",

    hour12: true,
  });
};

// ============================================================
// GENERATE STUDENT EXAM PDF
// ============================================================

const generateStudentExamPDF = async (testId, admissionNo ) => {
  let browser = null;

  try {
  

    // ====================================================
    // VALIDATION
    // ====================================================

    if (!testId || !admissionNo) {
      throw new Error("testId and admissionNo are required." + testId + admissionNo);
    }

    if (!ObjectId.isValid(testId)) {
      throw new Error("Invalid testId.");
    }

    // ====================================================
    // DATABASE
    // ====================================================

    const db = getDB();

    // ====================================================
    // FIND STUDENT
    // ====================================================

    const student = await db.collection("students").findOne({
      admissionNo: admissionNo.trim(),
    });

    if (!student) {
      throw new Error("Student not found.");
    }

    // VALIDATE STUDENT EMAIL EXISTANCE
    const studentEmail = student.email; // Ensure this matches your DB schema
    if (!studentEmail) {
      throw new Error("Student email address not found in the database.");
    }

    // ====================================================
    // FIND SCHEDULE
    // ====================================================

    const exam = await db.collection("schedule").findOne({
      _id: new ObjectId(testId),
    });

    if (!exam) {
      throw new Error("Scheduled examination not found.");
    }

    // CHECK UNIVERSITY CATEGORY
    if (String(exam.category || "").trim().toLowerCase() === "university") {
      throw new Error("Student reports are not generated for university examinations.");
    }

    // ====================================================
    // FIND STUDENT ATTEMPT
    // ====================================================

    const examAttempt = await db.collection("exam").findOne({
      testId: new ObjectId(testId),

      admissionNo: student.admissionNo,
    });

    if (!examAttempt) {
      throw new Error("Student exam attempt not found.");
    }

    // ====================================================
    // QUESTION SET ID
    // ====================================================

    if (!exam.questionSetId) {
      throw new Error("Question set not assigned.");
    }

    const questionSetId =
      exam.questionSetId instanceof ObjectId
        ? exam.questionSetId
        : new ObjectId(exam.questionSetId);

    // ====================================================
    // FIND QUESTION SET
    // ====================================================

    const questionSet = await db.collection("questions").findOne({
      _id: questionSetId,
    });

    if (!questionSet) {
      throw new Error("Question set not found.");
    }
    const questionCode = questionSet.questionCode || "N/A";

    const semester = exam.eligibility?.semester || examAttempt?.semester || student.semester || "";
    const defaultSubject = getSubjectDetails(semester);
    const subjectCode = exam.subjectCode || examAttempt?.subjectCode || defaultSubject.subjectCode;
    const subjectName = exam.subjectName || examAttempt?.subjectName || defaultSubject.subjectName;
    const semesterTitle = defaultSubject.semesterTitle;

    // ====================================================
    // QUESTIONS
    // ====================================================

    const questions = Array.isArray(questionSet.questions)
      ? questionSet.questions
      : [];

    if (questions.length === 0) {
      throw new Error("No questions found.");
    }

    // ====================================================
    // STUDENT ANSWERS
    // ====================================================

    const studentAnswers = Array.isArray(examAttempt.answers)
      ? examAttempt.answers
      : [];

    // ====================================================
    // LOGO
    // ====================================================

    const logoPath = path.join(__dirname, "../assets/vec-logo.png");

    let logoHTML = "";

    if (fs.existsSync(logoPath)) {
      const logoBuffer = fs.readFileSync(logoPath);

      const logoBase64 = logoBuffer.toString("base64");

      logoHTML = `
                <img
                    class="college-logo"
                    src="data:image/png;base64,${logoBase64}"
                />
            `;
    }

    // ====================================================
    // GENERATE QUESTIONS
    // ====================================================

    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;

    const questionHTML = questions
      .map((question, index) => {
        // ========================================
        // STUDENT ANSWER
        // ========================================

        const savedAnswer = studentAnswers.find(
          (item) => Number(item.questionNo) === Number(question.questionNo),
        );

        const studentAnswer =
          savedAnswer && savedAnswer.studentAnswer
            ? String(savedAnswer.studentAnswer).trim()
            : "";

        // ========================================
        // CORRECT ANSWER
        // ========================================

        const correctAnswer = question.answer
          ? String(question.answer).trim()
          : "";

        // ========================================
        // OPTION LETTERS
        // ========================================

        const studentLetter = getOptionLetter(question.options, studentAnswer);

        const correctLetter = getOptionLetter(question.options, correctAnswer);

        // ========================================
        // CHECK RESULT
        // ========================================

        const isCorrect =
          studentAnswer !== "" &&
          studentAnswer.toLowerCase() === correctAnswer.toLowerCase();

        if (!studentAnswer) {
          unansweredCount++;
        } else if (isCorrect) {
          correctCount++;
        } else {
          wrongCount++;
        }

        // ========================================
        // OPTIONS
        // ========================================

        const optionLetters = ["A", "B", "C", "D"];

        const optionsHTML = optionLetters
          .map((letter) => {
            const optionText =
              question.options && question.options[letter]
                ? question.options[letter]
                : "";

            const normalizedOption = String(optionText).trim().toLowerCase();

            const normalizedStudent = studentAnswer.trim().toLowerCase();

            const normalizedCorrect = correctAnswer.trim().toLowerCase();

            const isStudentOption =
              studentAnswer !== "" && normalizedOption === normalizedStudent;

            const isCorrectOption = normalizedOption === normalizedCorrect;

            let className = "option";

            if (isStudentOption && isCorrectOption) {
              className += " student-correct";
            } else if (isStudentOption) {
              className += " student-option";
            } else if (isCorrectOption) {
              className += " correct-option";
            }

            return `

                                    <span
                                        class="${className}"
                                    >

                                        <strong>
                                            ${letter}.
                                        </strong>

                                        ${escapeHtml(optionText)}

                                    </span>

                                `;
          })
          .join("");

        // ========================================
        // STATUS
        // ========================================

        let statusText = "";
        let statusClass = "";

        if (!studentAnswer) {
          statusText = "NOT ANSWERED";

          statusClass = "status-unanswered";
        } else if (isCorrect) {
          statusText = "CORRECT";

          statusClass = "status-correct";
        } else {
          statusText = "WRONG";

          statusClass = "status-wrong";
        }

        // ========================================
        // RETURN QUESTION HTML
        // ========================================

        return `

                        <div class="question">

                            <div class="question-text">

                                <strong>
                                    Q${index + 1}.
                                </strong>

                                ${escapeHtml(question.question)}

                            </div>


                            <div class="options">

                                ${optionsHTML}

                            </div>


                            <div class="answer-row">

                                <span>

                                    <strong>
                                        Student Answer:
                                    </strong>

                                    ${
                                      studentAnswer
                                        ? `
                                                <strong>
                                                    ${escapeHtml(
                                                      studentLetter,
                                                    )}.
                                                    ${escapeHtml(studentAnswer)}
                                                </strong>
                                            `
                                        : `
                                                <strong>
                                                    Not Answered
                                                </strong>
                                            `
                                    }

                                </span>


                                <span>

                                    <strong>
                                        Correct Answer:
                                    </strong>

                                    <strong>
                                        ${escapeHtml(correctLetter)}.
                                        ${escapeHtml(correctAnswer)}
                                        ✓
                                    </strong>

                                </span>


                                <span
                                    class="status ${statusClass}"
                                >
                                    ${statusText}
                                </span>

                            </div>

                        </div>

                    `;
      })
      .join("");

    // ====================================================
    // SUMMARY VALUES
    // ====================================================

    const isMalpractice =
      examAttempt.result === "Malpractice" ||
      examAttempt.malpractice?.status === true;

    const totalQuestions = questions.length;
    const marksPerQuestion = getMarksPerQuestion({
      category: examAttempt.category || exam.category,
      cie: examAttempt.cie || exam.cie,
    });

    const totalMarks =
      examAttempt.totalMarks ?? totalQuestions * marksPerQuestion;

    const obtainedMarks = isMalpractice
      ? 0
      : examAttempt.obtainedMarks ?? correctCount * marksPerQuestion;

    const percentage = isMalpractice
      ? "0.00"
      : examAttempt.percentage ??
        (totalMarks > 0 ? ((obtainedMarks / totalMarks) * 100).toFixed(2) : 0);

    const result = isMalpractice
      ? "Malpractice"
      : examAttempt.result || (Number(percentage) >= 50 ? "Pass" : "Fail");

    // ====================================================
    // HTML
    // ====================================================

    const html = `

<!DOCTYPE html>

<html>

<head>

<meta charset="UTF-8">

<title>
Velammal Engineering College - Exam Report
</title>


<style>


/* ==========================================================
   PAGE
   ========================================================== */

@page {

    size: A4;

    margin:
        12mm
        12mm
        15mm
        12mm;
}


* {

    box-sizing: border-box;

}


body {

    margin: 0;

    padding: 0;

    font-family:
        Arial,
        Helvetica,
        sans-serif;

    color: #111;

    font-size: 11px;

}


/* ==========================================================
   HEADER
   ========================================================== */

.college-header {

    text-align: center;

    padding-bottom: 10px;

    border-bottom:
        2px solid #111;

    margin-bottom: 12px;

}


.college-logo {

    width: 65px;

    height: 65px;

    object-fit: contain;

    margin-bottom: 3px;

}


.college-name {

    font-size: 19px;

    font-weight: bold;

    text-transform: uppercase;

    margin-bottom: 4px;

}


.college-autonomous {

    font-size: 10px;

    font-weight: 600;

    line-height: 1.4;

}


.college-address {

    font-size: 10px;

    margin-top: 2px;

}


.report-title {

    font-size: 16px;

    font-weight: bold;

    margin-top: 8px;

    letter-spacing: 1px;

}


/* ==========================================================
   STUDENT INFORMATION
   ========================================================== */

.student-info {

    border:
        1px solid #333;

    padding: 9px;

    margin-bottom: 14px;

}


.student-grid {

    display: grid;

    grid-template-columns:
        1fr 1fr;

    row-gap: 5px;

}


.student-field {

    font-size: 10.5px;

}


.student-field strong {

    font-weight: bold;

}


/* ==========================================================
   SUMMARY
   ========================================================== */

.summary {

    border:
        1px solid #333;

    margin-bottom: 15px;

    padding: 8px;

}


.summary-title {

    text-align: center;

    font-size: 12px;

    font-weight: bold;

    margin-bottom: 7px;

}


.summary-grid {

    display: grid;

    grid-template-columns:
        repeat(6, 1fr);

    gap: 5px;

}


.summary-box {

    border:
        1px solid #aaa;

    padding: 5px;

    text-align: center;

}


.summary-value {

    display: block;

    font-size: 13px;

    font-weight: bold;

}


.summary-label {

    display: block;

    font-size: 8px;

    margin-top: 2px;

}


/* ==========================================================
   QUESTIONS
   ========================================================== */

.question {

    page-break-inside: avoid;

    border-bottom:
        1px solid #999;

    padding-bottom: 11px;

    margin-bottom: 12px;

}


.question-text {

    font-size: 11.5px;

    line-height: 1.5;

    margin-bottom: 7px;

}


/* ==========================================================
   OPTIONS
   ========================================================== */

.options {

    display: flex;

    flex-wrap: wrap;

    align-items: center;

    gap: 6px;

    line-height: 1.7;

}


.option {

    display: inline-block;

    padding:
        3px
        7px;

    border:
        1px solid transparent;

    border-radius: 3px;

    white-space: nowrap;

}


/* Student selected answer */

.student-option {

    background:
        #fff176;

    border:
        1px solid #d6a700;

    font-weight: bold;

}


/* Correct answer */

.correct-option {

    font-weight: bold;

}


/* Student selected + correct */

.student-correct {

    background:
        #b9f6b5;

    border:
        2px solid #259b25;

    font-weight: bold;

}


/* ==========================================================
   ANSWER ROW
   ========================================================== */

.answer-row {

    display: flex;

    flex-wrap: wrap;

    align-items: center;

    gap: 14px;

    margin-top: 7px;

    padding:
        5px
        7px;

    background:
        #f5f5f5;

    border-radius: 3px;

    font-size: 9.5px;

}


.answer-row strong {

    font-weight: bold;

}


.status {

    margin-left: auto;

    font-weight: bold;

}


.status-correct {

    color: #138a13;

}


.status-wrong {

    color: #c00000;

}


.status-unanswered {

    color: #666;

}


/* ==========================================================
   FOOTER
   ========================================================== */

.footer {

    text-align: center;

    border-top:
        1px solid #999;

    padding-top: 7px;

    margin-top: 15px;

    font-size: 8px;

    color: #555;

}


/* ==========================================================
   MALPRACTICE STYLES
   ========================================================== */

.malpractice-banner {
    background: #fef2f2;
    border: 2px solid #ef4444;
    border-radius: 6px;
    padding: 10px 14px;
    margin-bottom: 12px;
    text-align: center;
}

.malpractice-title {
    color: #991b1b;
    font-size: 13px;
    font-weight: bold;
    letter-spacing: 0.5px;
}

.malpractice-desc {
    color: #b91c1c;
    font-size: 10px;
    margin-top: 3px;
}

.summary-box-malpractice {
    background: #fee2e2 !important;
    border: 2px solid #ef4444 !important;
}

.badge-malpractice {
    display: inline-block;
    background: #fee2e2;
    color: #991b1b;
    border: 1.5px solid #ef4444;
    padding: 2px 7px;
    border-radius: 4px;
    font-weight: bold;
    font-size: 9.5px;
    letter-spacing: 0.5px;
}

</style>

</head>


<body>


<!-- ========================================================
     COLLEGE HEADER
     ======================================================== -->

<div class="college-header">

    ${logoHTML}


    <div class="college-name">

        VELAMMAL ENGINEERING COLLEGE

    </div>


    <div class="college-autonomous">

        (An Autonomous Institution, Affiliated to
        Anna University-Chennai)

    </div>


    <div class="college-address">

        Velammal Newgen Ambattur-Redhills Road,
        Chennai - 600 066

    </div>


    <div class="report-title">

        ${subjectCode} - ${subjectName}

    </div>

    <div style="font-size: 11px; font-weight: bold; margin-top: 3px; color: #555;">

        EXAM REPORT (${questionCode})

    </div>

</div>


<!-- ========================================================
     STUDENT INFORMATION
     ======================================================== -->

<div class="student-info">

    <div class="student-grid">


        <div class="student-field">

            <strong>Name:</strong>

            ${escapeHtml(student.name || examAttempt.studentName || "-")}

        </div>


        <div class="student-field">

            <strong>Roll No:</strong>

            ${escapeHtml(student.rollNo || examAttempt.rollNo || "-")}

        </div>


        <div class="student-field">

            <strong>Register No:</strong>

            ${escapeHtml(student.registerNo || examAttempt.registerNo || "-")}

        </div>


        <div class="student-field">

            <strong>Admission No:</strong>

            ${escapeHtml(student.admissionNo || examAttempt.admissionNo || "-")}

        </div>


        <div class="student-field">

            <strong>Department:</strong>

            ${escapeHtml(student.department || examAttempt.department || "-")}

        </div>


        <div class="student-field">

            <strong>Section:</strong>

            ${escapeHtml(student.section || examAttempt.section || "-")}

        </div>


        <div class="student-field">

            <strong>Batch:</strong>

            ${escapeHtml(student.batch || examAttempt.batch || "-")}

        </div>


        <div class="student-field">

            <strong>Category:</strong>

            ${escapeHtml(exam.category || examAttempt.category || "-")}

        </div>


        <div class="student-field">

            <strong>Semester:</strong>

            ${escapeHtml(semester ? (semester.charAt(0).toUpperCase() + semester.slice(1)) : semesterTitle)}

        </div>


        <div class="student-field">

            <strong>Subject Code:</strong>

            ${escapeHtml(subjectCode)}

        </div>


        <div class="student-field">

            <strong>Subject Name:</strong>

            ${escapeHtml(subjectName)}

        </div>


        <div class="student-field">

            <strong>Status:</strong>

            ${isMalpractice ? '<span class="badge-malpractice">MALPRACTICE</span>' : '<span>Attended</span>'}

        </div>


    </div>

</div>


${
  isMalpractice
    ? `
<div class="malpractice-banner">
    <div class="malpractice-title">⚠️ MALPRACTICE DETECTED — CANDIDATE DISQUALIFIED</div>
    <div class="malpractice-desc">This examination was terminated due to security violations / malpractice detected during the assessment. Assessment result is marked as Disqualified.</div>
</div>
`
    : ""
}


<!-- ========================================================
     SUMMARY
     ======================================================== -->

<div class="summary">

    <div class="summary-title">

        EXAM SUMMARY

    </div>


    <div class="summary-grid">


        <div class="summary-box">

            <span class="summary-value">
                ${totalQuestions}
            </span>

            <span class="summary-label">
                QUESTIONS
            </span>

        </div>


        <div class="summary-box">

            <span class="summary-value">
                ${correctCount}
            </span>

            <span class="summary-label">
                CORRECT
            </span>

        </div>


        <div class="summary-box">

            <span class="summary-value">
                ${wrongCount}
            </span>

            <span class="summary-label">
                WRONG
            </span>

        </div>


        <div class="summary-box">

            <span class="summary-value">
                ${unansweredCount}
            </span>

            <span class="summary-label">
                UNANSWERED
            </span>

        </div>


        <div class="summary-box ${isMalpractice ? 'summary-box-malpractice' : ''}">

            <span class="summary-value" ${isMalpractice ? 'style="color: #b91c1c;"' : ''}>
                ${isMalpractice ? '0/' + totalMarks : `${obtainedMarks}/${totalMarks}`}
            </span>

            <span class="summary-label" ${isMalpractice ? 'style="color: #991b1b; font-weight: bold;"' : ''}>
                MARKS ${isMalpractice ? '(DISQUALIFIED)' : ''}
            </span>

        </div>


        <div class="summary-box ${isMalpractice ? 'summary-box-malpractice' : ''}">

            <span class="summary-value" ${isMalpractice ? 'style="color: #b91c1c;"' : ''}>
                ${isMalpractice ? 'MALPRACTICE' : `${percentage}%`}
            </span>

            <span class="summary-label" ${isMalpractice ? 'style="color: #991b1b; font-weight: bold;"' : ''}>
                RESULT: ${isMalpractice ? 'DISQUALIFIED' : escapeHtml(result)}
            </span>

        </div>


    </div>

</div>


<!-- ========================================================
     QUESTIONS
     ======================================================== -->

${questionHTML}


<!-- ========================================================
     FOOTER
     ======================================================== -->

<div class="footer">

    Velammal Engineering College -
    Examination Report

</div>


</body>

</html>

`;

    // ====================================================
    // PUPPETEER
    // ====================================================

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
            "--disable-gpu"
        ]
    });
    const page = await browser.newPage();

    await page.setContent(html, {
      waitUntil: "networkidle0",
    });

    // ====================================================
    // GENERATE PDF
    // ====================================================

    const pdfBuffer = await page.pdf({
      format: "A4",

      printBackground: true,

      preferCSSPageSize: true,

      margin: {
        top: "8mm",

        bottom: "10mm",

        left: "10mm",

        right: "10mm",
      },
    });

    await browser.close();

    browser = null;

    // ====================================================
    // FILE NAME
    // ====================================================

    const safeAdmissionNo = admissionNo.replace(/[^a-zA-Z0-9_-]/g, "_");

    const filename = `Velammal Engineering College - ${safeAdmissionNo}.pdf`;

    const examTitle = `${subjectCode} - ${subjectName}`;

    const studentName = student.name || examAttempt.studentName || "Student";
    const { addEmailToQueue } = require("../utils/sesEmailQueue");

    await addEmailToQueue(() =>
      sendExamPDFEmail({
        studentEmail,
        studentName,
        examTitle,
        questionCode,
        subjectCode,
        subjectName,
        questions,
        pdfBuffer,
        filename,
        isMalpractice,
      }),
    );

    // ====================================================
    // RESPONSE
    // ====================================================

    // Note: Removed res.setHeader application/pdf here
    // to prevent API conflicts when returning JSON.

    return {
      success: true,
      message: `Examination report generated and emailed successfully to ${studentEmail}.`,
    };
  } catch (error) {
    console.error("GENERATE STUDENT PDF ERROR:", error.message);

    if (browser) {
      try {
        await browser.close();
      } catch (e) {}
    }

    throw new Error(error.message || "Failed to generate and email examination PDF.");
  }
};

module.exports = {
  generateStudentExamPDF,
};
const { ObjectId } = require("mongodb");
const { getDB } = require("../../config/db");
const {
  generateStudentExamPDF,
} = require("../../service/student_result.service");
const {
  getISTDate,
  getISTMinutes,
  EXAM_START_MINUTES_IST,
  EXAM_END_MINUTES_IST,
} = require("../../helper/ist_converter");
const { getSubjectDetails } = require("../../utils/subjectHelper");
const { getMarksPerQuestion } = require("../../utils/marksHelper");

// =====================================================
// SHUFFLE HELPERS (FISHER-YATES)
// =====================================================
const shuffleArray = (array) => {
  if (!Array.isArray(array)) return [];
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

const shuffleQuestionOptions = (options) => {
  if (!options) return {};
  if (Array.isArray(options)) {
    const shuffledList = shuffleArray(options);
    return shuffledList.map((opt, i) => {
      if (typeof opt === "object" && opt !== null) {
        return {
          ...opt,
          key: String.fromCharCode(65 + i),
        };
      }
      return {
        key: String.fromCharCode(65 + i),
        value: String(opt),
      };
    });
  }
  if (typeof options === "object") {
    const entries = Object.entries(options);
    const shuffledValues = shuffleArray(entries.map(([_, val]) => String(val)));
    const shuffledOptions = {};
    shuffledValues.forEach((val, i) => {
      const key = String.fromCharCode(65 + i);
      shuffledOptions[key] = val;
    });
    return shuffledOptions;
  }
  return options;
};

// =====================================================
// START EXAM
// =====================================================
const startExam = async (req, res) => {
  try {
    const { testcode, admissionNo } = req.body;

    // =====================================================
    // VALIDATION
    // =====================================================

    if (!testcode || !admissionNo) {
      return res.status(400).json({
        success: false,
        message: "Test code and Admission Number are required.",
      });
    }

    const db = getDB();

    const exam = await db.collection("schedule").findOne({
      testcode: {
        $regex: new RegExp(`^${testcode.trim()}$`, "i"),
      },
    });

    // =====================================================
    // FIND SCHEDULED EXAM
    // =====================================================

    if (!exam) {
      return res.status(404).json({
        success: false,
        message: "Invalid Test Code.",
      });
    }

    // =====================================================
    // CHECK EXAM TIME (8:30 AM to 5:00 PM IST)
    // =====================================================

    const now = new Date();
    const istMinutesNow = getISTMinutes(now);

    if (
      istMinutesNow < EXAM_START_MINUTES_IST ||
      istMinutesNow >= EXAM_END_MINUTES_IST
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Examinations are only permitted during College Timing.",
      });
    }

    const istNow = getISTDate(now);
    const secondsUntil5pmIST = Math.max(
      0,
      (EXAM_END_MINUTES_IST - istMinutesNow) * 60 - istNow.getSeconds()
    );

    const startTime = exam.startTime ? new Date(exam.startTime) : null;

    const endTime = exam.endTime ? new Date(exam.endTime) : null;

    const secondsUntilScheduleEnd = endTime
      ? Math.max(0, Math.floor((endTime.getTime() - now.getTime()) / 1000))
      : null;

    const capRemainingSeconds = (seconds) => {
      let capped = Math.min(Math.max(0, Math.floor(Number(seconds || 0))), secondsUntil5pmIST);
      if (secondsUntilScheduleEnd !== null) {
        capped = Math.min(capped, secondsUntilScheduleEnd);
      }
      return Math.max(0, capped);
    };

    if (exam.status === "Completed") {
      return res.status(403).json({
        success: false,
        message: "This examination has been ended.",
      });
    }

    if (startTime && now < startTime) {
      return res.status(403).json({
        success: false,
        message: "Exam has not started yet.",
        startTime,
      });
    }

    if (endTime && now >= endTime) {
      return res.status(403).json({
        success: false,
        message: "Exam time has ended.",
        endTime,
      });
    }

    // =====================================================
    // FIND STUDENT
    // =====================================================

    const student = await db.collection("students").findOne({
      admissionNo: admissionNo.trim(),
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    // =====================================================
    // CHECK ELIGIBILITY
    // =====================================================

    if (
      exam.eligibility?.department &&
      exam.eligibility.department !== student.department
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not eligible for this examination.",
      });
    }

    if (exam.eligibility?.batch && exam.eligibility.batch !== student.batch) {
      return res.status(403).json({
        success: false,
        message: "You are not eligible for this examination.",
      });
    }

    if (
      exam.eligibility?.section &&
      String(exam.eligibility.section).trim().toUpperCase() !== "ALL" &&
      exam.eligibility.section !== student.section
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not eligible for this examination.",
      });
    }

    const eligibleAdmissions = Array.isArray(exam.eligibility?.admissionNo)
      ? exam.eligibility.admissionNo
          .map((a) => String(a || "").trim().toUpperCase())
          .filter(Boolean)
      : [];

    if (eligibleAdmissions.length > 0) {
      const studentAdm = String(student.admissionNo || "").trim().toUpperCase();
      const studentUser = String(student.username || "").trim().toUpperCase();
      if (
        !eligibleAdmissions.includes(studentAdm) &&
        (!studentUser || !eligibleAdmissions.includes(studentUser))
      ) {
        return res.status(403).json({
          success: false,
          message: "You are not eligible for this examination.",
        });
      }
    } else if (
      ["university", "retest"].includes(
        String(exam.category || "").trim().toLowerCase(),
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not eligible for this examination.",
      });
    }

    // =====================================================
    // CHECK QUESTION SET ID
    // =====================================================

    if (!exam.questionSetId) {
      return res.status(404).json({
        success: false,
        message: "Question set not assigned to this exam.",
      });
    }

    if (!ObjectId.isValid(exam.questionSetId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid questionSetId.",
      });
    }

    // =====================================================
    // GET QUESTION SET
    // =====================================================

    const questionSetId =
      exam.questionSetId instanceof ObjectId
        ? exam.questionSetId
        : ObjectId.isValid(exam.questionSetId)
          ? new ObjectId(exam.questionSetId)
          : null;

    const questionSet = await db.collection("questions").findOne({
      $or: [
        ...(questionSetId ? [{ _id: questionSetId }] : []),
        { _id: String(exam.questionSetId) },
        ...(exam.questionCode ? [{ questionCode: String(exam.questionCode).trim() }] : []),
      ],
    });

    if (!questionSet) {
      return res.status(404).json({
        success: false,
        message: "Question set not found.",
      });
    }

    if (
      !Array.isArray(questionSet.questions) ||
      questionSet.questions.length === 0
    ) {
      return res.status(404).json({
        success: false,
        message: "No questions found.",
      });
    }

    // =====================================================
    // GET CIE
    // =====================================================

    const cie = exam.cie || null;

    // =====================================================
    // REMOVE CORRECT ANSWERS & SHUFFLE QUESTIONS + OPTIONS
    // =====================================================

    const preparedQuestions = questionSet.questions.map((question, index) => ({
      questionNo: question.questionNo != null ? question.questionNo : index + 1,
      id: question.questionNo != null ? question.questionNo : index + 1,
      question: question.question || question.questionText || "",
      options: shuffleQuestionOptions(question.options),
    }));

    const questions = shuffleArray(preparedQuestions);

    // =====================================================
    // CHECK PREVIOUS EXAM ATTEMPT
    // =====================================================

    const alreadyAttempted = await db.collection("exam").findOne({
      testId: exam._id,
      admissionNo: student.admissionNo,
    });

    // =====================================================
    // CHECK MALPRACTICE (DO NOT RESUME FOR MALPRACTICE)
    // =====================================================

    const malpracticeCount = await db.collection("malpractice").countDocuments({
      testId: exam._id,
      admissionNo: student.admissionNo,
    });

    if (
      alreadyAttempted &&
      (alreadyAttempted.result === "Malpractice" ||
        alreadyAttempted.malpractice?.status === true ||
        malpracticeCount >= 3)
    ) {
      return res.status(403).json({
        success: false,
        message: "Examination closed due to malpractice.",
        result: "Malpractice",
        malpractice: true,
        status: false,
      });
    }

    // =====================================================
    // ALREADY SUBMITTED (AND NOT ALLOWED TO RESUME)
    // =====================================================

    if (
      alreadyAttempted &&
      alreadyAttempted.status === false &&
      alreadyAttempted.allowResume !== true
    ) {
      return res.status(403).json({
        success: false,
        message: "You have already attended this examination.",
        status: false,
      });
    }

    // =====================================================
    // EXAM ALREADY STARTED OR UNLOCKED FOR RESUME
    // =====================================================

    if (
      alreadyAttempted &&
      (alreadyAttempted.status === true || alreadyAttempted.allowResume === true)
    ) {
      if (alreadyAttempted.allowResume === true) {
        const questionsToSend =
          Array.isArray(alreadyAttempted.questions) &&
          alreadyAttempted.questions.length > 0
            ? alreadyAttempted.questions
            : questions;

        // Calculate remaining seconds based on previously recorded timeRemaining or time elapsed
        const totalExamDurationSeconds = Number(exam.duration || 0) * 60;
        let remainingSeconds = totalExamDurationSeconds;

        if (
          alreadyAttempted.timeRemaining != null &&
          Number(alreadyAttempted.timeRemaining) > 0
        ) {
          remainingSeconds = Math.min(
            Math.floor(Number(alreadyAttempted.timeRemaining)),
            totalExamDurationSeconds
          );
        } else if (alreadyAttempted.startedAt) {
          const lastActive =
            alreadyAttempted.updatedAt ||
            alreadyAttempted.submittedAt ||
            alreadyAttempted.lastResumedAt ||
            new Date();
          const elapsed = Math.floor(
            (new Date(lastActive) - new Date(alreadyAttempted.startedAt)) / 1000
          );
          if (elapsed > 0 && elapsed < totalExamDurationSeconds) {
            remainingSeconds = totalExamDurationSeconds - elapsed;
          }
        }

        // Cap remaining time by 5:00 PM IST and scheduled endTime before saving
        remainingSeconds = capRemainingSeconds(remainingSeconds);

        // Single-use resume: reset permission on both collections immediately upon starting
        await db.collection("exam").updateOne(
          { _id: alreadyAttempted._id },
          {
            $set: {
              status: true,
              result: "Pending",
              allowResume: false,
              timeRemaining: remainingSeconds,
              lastResumedAt: new Date(),
              updatedAt: new Date(),
            },
          }
        );

        await db.collection("students").updateOne(
          { admissionNo: student.admissionNo },
          {
            $set: {
              allowResume: false,
            },
          }
        );

        return res.status(200).json({
          success: true,
          message: "Exam resumed successfully.",
          examId: alreadyAttempted._id,
          testId: exam._id,
          questionSetId: exam.questionSetId,
          title: exam.title || null,
          category: exam.category || null,
          cie: cie,
          type: exam.type || questionSet.type || "audio",
          duration: exam.duration,
          semester: exam.eligibility?.semester || student.semester || null,
          subjectName:
            exam.subjectName ||
            getSubjectDetails(exam.eligibility?.semester || student.semester).subjectName,
          subjectCode:
            exam.subjectCode ||
            getSubjectDetails(exam.eligibility?.semester || student.semester).subjectCode,
          timeRemaining: remainingSeconds,
          startedAt: alreadyAttempted.startedAt,
          endTime: endTime,
          serverTime: now,
          totalQuestions: questionsToSend.length,
          audioUrl: questionSet.audioUrl || null,
          passage: questionSet.passage || alreadyAttempted.passage || null,
          questions: questionsToSend,
          savedAnswers: alreadyAttempted.answers || [],
          resumed: true,
        });
      }

      return res.status(400).json({
        success: false,
        message: "Exam already started. Contact staff to resume.",
      });
    }

    // =====================================================
    // CREATE NEW EXAM ATTEMPT
    // =====================================================

    const startedAt = new Date();
    const marksPerQuestion = getMarksPerQuestion({
      category: exam.category,
      cie,
      retestFor: exam.retestFor || null,
    });

    const examAttempt = {
      testId: exam._id,

      questionSetId: exam.questionSetId,

      questionCode: questionSet.questionCode || exam.questionCode || null,

      title: exam.title || null,

      category: exam.category || null,

      retestFor: exam.retestFor || null,

      type: exam.type || questionSet.type || "audio",

      passage: questionSet.passage || null,

      // CIE I / II / III
      cie: cie,

      admissionNo: student.admissionNo,

      registerNo: student.registerNo,

      studentName: student.name,

      department: student.department,

      batch: student.batch,

      year: student.year,

      section: student.section,

      semester: exam.eligibility?.semester || student.semester || null,

      subjectName:
        exam.subjectName ||
        getSubjectDetails(exam.eligibility?.semester || student.semester).subjectName,

      subjectCode:
        exam.subjectCode ||
        getSubjectDetails(exam.eligibility?.semester || student.semester).subjectCode,

      answers: [],

      questions,

      totalQuestions: questions.length,

      obtainedMarks: 0,

      totalMarks: questions.length * marksPerQuestion,

      percentage: 0,

      result: "Pending",

      malpractice: {
        status: false,
        reason: "",
      },

      // true = exam active
      // false = exam submitted
      status: true,

      timeRemaining: capRemainingSeconds(Number(exam.duration || 0) * 60),

      timeSpent: 0,

      startedAt: startedAt,

      submittedAt: null,

      createdAt: startedAt,

      updatedAt: startedAt,
    };

    // =====================================================
    // INSERT EXAM ATTEMPT
    // =====================================================

    const insertResult = await db.collection("exam").insertOne(examAttempt);

    // =====================================================
    // RESPONSE
    // =====================================================

    return res.status(200).json({
      success: true,

      message: "Exam started successfully.",

      examId: insertResult.insertedId,

      testId: exam._id,

      questionSetId: exam.questionSetId,

      title: exam.title || null,

      category: exam.category || null,

      // CIE I / II / III
      cie: cie,

      duration: exam.duration,

      semester: exam.eligibility?.semester || student.semester || null,

      subjectName:
        exam.subjectName ||
        getSubjectDetails(exam.eligibility?.semester || student.semester).subjectName,

      subjectCode:
        exam.subjectCode ||
        getSubjectDetails(exam.eligibility?.semester || student.semester).subjectCode,

      timeRemaining: capRemainingSeconds(Number(exam.duration || 0) * 60),

      startedAt: startedAt,

      endTime: endTime,

      serverTime: now,

      totalQuestions: questions.length,

      type: exam.type || questionSet.type || "audio",

      passage: questionSet.passage || null,

      audioUrl: questionSet.audioUrl || null,

      questions,
    });
  } catch (error) {
    console.error("START EXAM ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to start exam.",
      error: error.message || "Unexpected server error.",
    });
  }
};

// =========================
// SUBMIT EXAM
// =========================
const submitExam = async (req, res) => {
  try {
    const db = getDB();

    const { testId, admissionNo } = req.body;

    // ----------------------------
    // Validation
    // ----------------------------
    if (!testId || !admissionNo) {
      return res.status(400).json({
        success: false,
        message: "testId and admissionNo are required.",
      });
    }

    // ----------------------------
    // Student
    // ----------------------------
    const student = await db.collection("students").findOne({
      admissionNo,
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    // ----------------------------
    // Scheduled Test
    // ----------------------------
    const test = await db.collection("schedule").findOne({
      _id: new ObjectId(testId),
    });

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Scheduled Test not found.",
      });
    }

    // ----------------------------
    // Exam Attempt
    // ----------------------------
    const examAttempt = await db.collection("exam").findOne({
      testId: new ObjectId(testId),
      admissionNo,
    });

    if (!examAttempt) {
      return res.status(400).json({
        success: false,
        message: "Please start the exam first.",
      });
    }

    if (examAttempt.result === "Malpractice") {
      return res.status(403).json({
        success: false,
        message: "Examination closed due to malpractice.",
        result: examAttempt.result,
      });
    }

    if (examAttempt.status === false) {
      if (examAttempt.autoSubmitted === true) {
        return res.status(200).json({
          success: true,
          autoSubmitted: true,
          message:
            "Examination time ended and your answers were automatically submitted.",
          data: examAttempt,
        });
      }

      return res.status(403).json({
        success: false,
        message: "You have already submitted this examination.",
        result: examAttempt.result,
      });
    }

    // ----------------------------
    // Question Set
    // ----------------------------
    const questionSet = await db.collection("questions").findOne({
      _id: new ObjectId(test.questionSetId),
    });

    if (!questionSet) {
      return res.status(404).json({
        success: false,
        message: "Question set not found.",
      });
    }

    // ----------------------------
    // Read Saved Answers
    // ----------------------------
    const answers = examAttempt.answers || [];
    const marksPerQuestion = getMarksPerQuestion({
      category: examAttempt.category || test.category,
      cie: examAttempt.cie || test.cie,
      retestFor: examAttempt.retestFor || test.retestFor || null,
    });

    let obtainedMarks = 0;
    let correctAnswers = 0;
    let wrongAnswers = 0;

    const evaluatedAnswers = [];

    // ----------------------------
    // Evaluate Answers
    // ----------------------------
    for (const question of questionSet.questions) {
      const submitted = answers.find(
        (a) => Number(a.questionNo) === Number(question.questionNo),
      );

      const studentAnswer = submitted
        ? String(submitted.studentAnswer).trim().toUpperCase()
        : "";

      const correctAnswer = String(question.answer).trim().toUpperCase();

      const isCorrect = studentAnswer === correctAnswer;

      if (isCorrect) {
        obtainedMarks += marksPerQuestion;
        correctAnswers++;
      } else {
        wrongAnswers++;
      }

      evaluatedAnswers.push({
        questionNo: question.questionNo,
        question: question.question,
        options: question.options,
        studentAnswer,
        correctAnswer,
        marks: isCorrect ? marksPerQuestion : 0,
      });
    }

    // ----------------------------
    // Result
    // ----------------------------
    const totalQuestions = questionSet.questions.length;
    const totalMarks = totalQuestions * marksPerQuestion;

    const percentage =
      totalMarks === 0
        ? 0
        : Number(((obtainedMarks / totalMarks) * 100).toFixed(2));

    const result = percentage >= 50 ? "Pass" : "Fail";

    // ----------------------------
    // Update Exam
    // ----------------------------
    await db.collection("exam").updateOne(
      {
        _id: examAttempt._id,
      },
      {
        $set: {
          answers: evaluatedAnswers,
          totalQuestions,
          correctAnswers,
          wrongAnswers,
          obtainedMarks,
          totalMarks,
          percentage,
          result,
          malpractice: {
            status: false,
            reason: "",
          },
          allowResume: false,
          status: false,
          submittedAt: new Date().toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          }),
          updatedAt: new Date().toLocaleString("en-IN", {
            timeZone: "Asia/Kolkata",
          }),
        },
      },
    );

    await db.collection("students").updateOne(
      { admissionNo: String(admissionNo).trim() },
      {
        $set: {
          allowResume: false,
        },
      }
    );

    // ----------------------------
    // Response
    // ----------------------------
    const updatedExam = await db.collection("exam").findOne({
      _id: examAttempt._id,
    });

    // Send email to student on exam submission (for non-university exams)
    const isUniversity =
      String(examAttempt.category || "").trim().toLowerCase() === "university";

    if (!isUniversity && examAttempt.testId && admissionNo) {
      generateStudentExamPDF(examAttempt.testId, admissionNo).catch((err) => {
        console.error(
          `[SUBMIT EXAM] Error sending result mail for ${admissionNo}:`,
          err.message
        );
      });
    }

    return res.status(200).json({
      success: true,
      message: "Exam submitted successfully.",
      data: updatedExam,
    });
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      success: false,
      message: "Failed to load exam.",
      error: error.message || "Unexpected server error.",
    });
  }
};
const syncExam = async (req, res) => {
  try {
    const db = getDB();

    const { testId, admissionNo, questionNo, studentAnswer, timeRemaining } = req.body;

    const now = new Date();
    const istMinutesNow = getISTMinutes(now);

    if (
      istMinutesNow < EXAM_START_MINUTES_IST ||
      istMinutesNow >= EXAM_END_MINUTES_IST
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Examination hours have ended (Examinations are restricted to 8:30 AM - 5:00 PM IST).",
      });
    }

    // ----------------------------
    // Handle time-only sync/heartbeat
    // ----------------------------
    if (questionNo == null && timeRemaining != null) {
      if (!testId || !admissionNo || !ObjectId.isValid(testId)) {
        return res.status(400).json({
          success: false,
          message: "Valid testId and admissionNo are required.",
        });
      }

      const existingExam = await db.collection("exam").findOne({
        testId: new ObjectId(testId),
        admissionNo: String(admissionNo).trim(),
      });

      if (existingExam?.result === "Malpractice") {
        return res.status(403).json({
          success: false,
          message: "Examination closed due to malpractice.",
          result: "Malpractice",
        });
      }

      const remainingSecs = Math.max(0, Math.floor(Number(timeRemaining)));
      await db.collection("exam").updateOne(
        {
          testId: new ObjectId(testId),
          admissionNo: String(admissionNo).trim(),
          status: true,
        },
        {
          $set: {
            timeRemaining: remainingSecs,
            updatedAt: new Date(),
          },
        }
      );

      return res.status(200).json({
        success: true,
        message: "Exam time synced successfully.",
      });
    }

    // ----------------------------
    // Validation for question answer sync
    // ----------------------------
    if (
      !testId ||
      !admissionNo ||
      questionNo == null ||
      studentAnswer == null ||
      String(studentAnswer).trim() === ""
    ) {
      return res.status(400).json({
        success: false,
        message:
          "testId, admissionNo, questionNo and studentAnswer are required.",
      });
    }

    // =====================================================
    // 2. VALIDATE TEST ID
    // =====================================================

    if (!ObjectId.isValid(testId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid testId.",
      });
    }

    // =====================================================
    // 3. FIND STUDENT
    // =====================================================

    const student = await db.collection("students").findOne({
      admissionNo,
    });

    if (!student) {
      return res.status(404).json({
        success: false,
        message: "Student not found.",
      });
    }

    // =====================================================
    // 4. FIND SCHEDULED TEST
    // =====================================================

    const test = await db.collection("schedule").findOne({
      _id: new ObjectId(testId),
    });

    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Scheduled Test not found.",
      });
    }

    // =====================================================
    // 5. CHECK QUESTION SET
    // =====================================================

    if (!test.questionSetId) {
      return res.status(404).json({
        success: false,
        message: "Question set is not assigned to this test.",
      });
    }

    if (!ObjectId.isValid(test.questionSetId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid questionSetId in scheduled test.",
      });
    }

    // =====================================================
    // 6. FIND QUESTION SET
    // =====================================================

    const questionSet = await db.collection("questions").findOne({
      _id: new ObjectId(test.questionSetId),
    });

    if (!questionSet) {
      return res.status(404).json({
        success: false,
        message: "Question set not found.",
      });
    }

    // =====================================================
    // 7. CHECK QUESTIONS
    // =====================================================

    if (
      !Array.isArray(questionSet.questions) ||
      questionSet.questions.length === 0
    ) {
      return res.status(404).json({
        success: false,
        message: "No questions found in this question set.",
      });
    }

    // =====================================================
    // 8. FIND QUESTION BY QUESTION NO
    // =====================================================

    const question = questionSet.questions.find(
      (q) => Number(q.questionNo) === Number(questionNo),
    );

    if (!question) {
      return res.status(404).json({
        success: false,
        message: `Question ${questionNo} does not exist.`,
      });
    }

    // =====================================================
    // 9. NORMALIZE STUDENT ANSWER
    // =====================================================

    const normalizedStudentAnswer = String(studentAnswer).trim();

    // =====================================================
    // 10. VALIDATE ANSWER AGAINST OPTION VALUES
    //
    // Example:
    //
    // options:
    // {
    //     A: "Slow",
    //     B: "Clumsy",
    //     C: "Quick",
    //     D: "Unsteady"
    // }
    //
    // Student can send:
    //
    // "Quick"
    //
    // NOT:
    //
    // "C"
    // =====================================================

    if (!question.options || typeof question.options !== "object") {
      return res.status(500).json({
        success: false,
        message: `Options are missing for question ${questionNo}.`,
      });
    }

    const optionValues = Object.values(question.options).map((option) =>
      String(option).trim(),
    );

    const answerExistsInOptions = optionValues.some(
      (option) =>
        option.toLowerCase() === normalizedStudentAnswer.toLowerCase(),
    );

    if (!answerExistsInOptions) {
      return res.status(400).json({
        success: false,
        message: `Invalid answer '${normalizedStudentAnswer}' for question ${questionNo}.`,
      });
    }

    // =====================================================
    // 11. FIND EXAM ATTEMPT
    // =====================================================

    const examAttempt = await db.collection("exam").findOne({
      testId: new ObjectId(testId),
      admissionNo: student.admissionNo,
    });

    if (!examAttempt) {
      return res.status(400).json({
        success: false,
        message: "Please start the exam first.",
      });
    }

    // =====================================================
    // 12. CHECK SUBMITTED
    // =====================================================

    if (examAttempt.status === false || examAttempt.result === "Malpractice") {
      return res.status(403).json({
        success: false,
        message:
          examAttempt.result === "Malpractice"
            ? "Examination closed due to malpractice."
            : "Exam has already been submitted.",
        result: examAttempt.result,
      });
    }

    // =====================================================
    // 13. ENSURE ANSWERS ARRAY
    // =====================================================

    if (!Array.isArray(examAttempt.answers)) {
      await db.collection("exam").updateOne(
        {
          _id: examAttempt._id,
        },
        {
          $set: {
            answers: [],
            updatedAt: new Date(),
          },
        },
      );

      examAttempt.answers = [];
    }

    // =====================================================
    // 14. CHECK EXISTING ANSWER
    // =====================================================

    const existingAnswer = examAttempt.answers.find(
      (answer) => Number(answer.questionNo) === Number(questionNo),
    );

    // =====================================================
    // 15. UPDATE EXISTING ANSWER
    // =====================================================

    if (existingAnswer) {
      await db.collection("exam").updateOne(
        {
          _id: examAttempt._id,
          "answers.questionNo": Number(questionNo),
        },
        {
          $set: {
            "answers.$.studentAnswer": String(studentAnswer)
              .trim()
              .toUpperCase(),
            ...(timeRemaining != null && !isNaN(Number(timeRemaining))
              ? { timeRemaining: Math.max(0, Math.floor(Number(timeRemaining))) }
              : {}),
            updatedAt: new Date(),
          },
        },
      );
    }

    // =====================================================
    // 16. INSERT NEW ANSWER
    // =====================================================
    else {
      await db.collection("exam").updateOne(
        {
          _id: examAttempt._id,
        },
        {
          $push: {
            answers: {
              questionNo: Number(questionNo),

              studentAnswer: normalizedStudentAnswer,
            },
          },
          $set: {
            ...(timeRemaining != null && !isNaN(Number(timeRemaining))
              ? { timeRemaining: Math.max(0, Math.floor(Number(timeRemaining))) }
              : {}),
            updatedAt: new Date(),
          },
        },
      );
    }

    // =====================================================
    // 17. GET UPDATED EXAM
    // =====================================================

    const updatedExam = await db.collection("exam").findOne({
      _id: examAttempt._id,
    });

    return res.status(200).json({
      success: true,

      message: existingAnswer
        ? "Answer updated successfully."
        : "Answer synchronized successfully.",

      data: {
        testId: updatedExam.testId,

        admissionNo: updatedExam.admissionNo,

        questionNo: Number(questionNo),

        studentAnswer: normalizedStudentAnswer,

        totalAnswered: updatedExam.answers.length,
      },
    });
  } catch (error) {
    console.error("SYNC EXAM ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to sync exam.",
      error: error.message || "Unexpected server error.",
    });
  }
};

module.exports = {
  startExam,
  submitExam,
  syncExam,
};

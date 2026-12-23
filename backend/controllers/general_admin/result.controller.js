const {
  generateAndSaveClassReport,
  getStoredClassReport,
  countAvailableTestsForClass,
  checkNewTestAssignedAfterReport,
  isAnyExamOngoingForClass,
  hasUnrecordedCompleteTest,
} = require("../../service/class_report.service");

// ============================================================
// GENERATE / FETCH EXAM REPORT
// ============================================================

const generateExamReport = async (req, res) => {
  try {
    const data = req.body;

    if (!data || Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Request body is required.",
      });
    }

    const {
      batch,
      department,
      section,
      cie,
      semester,
      academicYear,
      session,
      date,
      category,
      refresh,
    } = data;

    // Report categories are strictly "normal" and "university" (retest marks are included in normal)
    const normalizedCategory =
      String(category || "").trim().toLowerCase() === "university"
        ? "university"
        : "normal";

    // Restrict University category reports to administrators only
    if (normalizedCategory === "university" && req.user?.role !== "admin") {
      return res.status(403).json({
        success: false,
        message:
          "University examination reports are restricted to administrators only.",
      });
    }

    // No CIE for University examination; University reports are department-wide (section = "ALL")
    const effectiveCie = normalizedCategory === "university" ? null : (cie || null);
    const effectiveSection = normalizedCategory === "university" ? "ALL" : section;
    const rawSession = String(session || "").trim().toUpperCase();
    const effectiveSession = ["FN", "AN"].includes(rawSession) ? rawSession : null;
    const rawDate = String(date || "").trim();
    const effectiveDate =
      normalizedCategory === "university" && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : null;

    // 1. Check "result" collection first to fetch stored URL immediately
    if (!refresh) {
      const storedReport = await getStoredClassReport({
        batch,
        department,
        section: effectiveSection,
        semester,
        category: normalizedCategory,
        cie: effectiveCie,
        session: effectiveSession,
        date: effectiveDate,
      });

      if (storedReport && storedReport.url) {
        // Check if any exam is currently ongoing (not completed) for this class
        const isExamOngoing = await isAnyExamOngoingForClass({
          batch,
          department,
          section: effectiveSection,
          semester,
          category: normalizedCategory,
          cie: effectiveCie,
          academicYear,
        });

        // Check if any completed test is unrecorded or updated after the stored report was generated
        const hasUnrecordedComplete = await hasUnrecordedCompleteTest({
          batch,
          department,
          section: effectiveSection,
          semester,
          category: normalizedCategory,
          cie: effectiveCie,
          academicYear,
          storedReport,
        });

        // Check if any test was assigned, scheduled, or submitted AFTER the saved result timestamp
        const hasNewTestAssigned = await checkNewTestAssignedAfterReport({
          batch,
          department,
          section: effectiveSection,
          semester,
          category: normalizedCategory,
          cie: effectiveCie,
          academicYear,
          reportUpdatedAt: storedReport.updatedAt || storedReport.createdAt,
        });

        // Count currently scheduled/conducted tests for this CIE
        const availableTestCount = await countAvailableTestsForClass({
          batch,
          department,
          section: effectiveSection,
          semester,
          category: normalizedCategory,
          cie: effectiveCie,
          academicYear,
          session: effectiveSession,
          date: effectiveDate,
        });

        // If any exam is currently ongoing, or any completed test is unrecorded,
        // or any test was assigned after the saved result, or available test count has increased:
        // Regenerate the report every time!
        const baselineCount =
          storedReport.scheduleCount !== undefined && storedReport.scheduleCount !== null
            ? storedReport.scheduleCount
            : storedReport.testCount;

        if (
          isExamOngoing ||
          hasUnrecordedComplete ||
          hasNewTestAssigned ||
          (baselineCount !== undefined &&
            baselineCount !== null &&
            availableTestCount > baselineCount)
        ) {
          console.log(
            `[CLASS REPORT] Regenerating report: isExamOngoing=${isExamOngoing}, hasUnrecordedComplete=${hasUnrecordedComplete}, hasNewTestAssigned=${hasNewTestAssigned} (stored count: ${baselineCount}, current count: ${availableTestCount})`
          );
        } else {
          return res.status(200).json({
            success: true,
            message: "Exam report fetched successfully from result collection.",
            data: {
              key: storedReport.key,
              url: storedReport.url,
              filename: storedReport.filename,
              totalStudents: storedReport.totalStudents,
              staff: storedReport.staff,
              category: storedReport.category,
              cie: storedReport.cie,
              semester: storedReport.semester,
              updatedAt: storedReport.updatedAt,
              fromResultCollection: true,
            },
          });
        }
      }
    }

    // 2. If not yet stored in result collection or refresh requested, generate and store
    const generatedReport = await generateAndSaveClassReport({
      batch,
      department,
      section: effectiveSection,
      semester,
      category: normalizedCategory,
      cie: effectiveCie,
      academicYear,
      session: effectiveSession,
      date: effectiveDate,
    });

    return res.status(200).json({
      success: true,
      message: "Exam report generated and stored successfully.",
      data: generatedReport,
    });
  } catch (error) {
    console.error("Exam report error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to generate examination report.",
      error: error.message || "Unexpected server error.",
    });
  }
};

module.exports = {
  generateExamReport,
};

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

    // Always regenerate fresh report on demand and return PDF data without redirecting to S3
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

/**
 * Returns the marks awarded per question based on exam category and CIE.
 * University exams and CIE III (Model) exams award 2 marks per question;
 * all other exams (CIE I, CIE II, etc.) award 1 mark per question.
 */
const getMarksPerQuestion = ({ category, cie, retestFor } = {}) => {
  const cleanCategory = String(category || "").trim().toLowerCase();
  if (cleanCategory === "university") {
    return 2;
  }

  const cleanRetestFor = String(retestFor || "").trim().toLowerCase();
  if (cleanCategory === "retest" && cleanRetestFor === "university") {
    return 2;
  }

  const cleanCie = String(cie || "")
    .trim()
    .toUpperCase()
    .replace(/^CIE[\s-]*/i, "");

  if (cleanCie === "III" || cleanCie === "3" || cleanCie === "UNIVERSITY") {
    return 2;
  }

  return 1;
};

module.exports = {
  getMarksPerQuestion,
};

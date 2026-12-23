import { useEffect, useMemo, useState } from "react";
import {
  getScheduleFormData,
  getExistingStudents,
  updateStudentProfileAccess,
  getAcademicYear,
  updateAcademicYear,
  getSubjects,
  updateSubjects,
  updateStudentDetailsByAdmin,
} from "../../services/adminService";
import { getApiErrorMessage } from "../../utils/apiError";
import {
  ShieldCheck,
  Users,
  GraduationCap,
  Building2,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Filter,
  CalendarDays,
  Pencil,
  Power,
  UserCheck,
  AlertCircle,
  X,
  BookOpen,
  Plus,
  Trash2,
  RotateCcw,
} from "lucide-react";

import ThemeDropdown from "../../components/common/ThemeDropDown";

import "./ProfileEdit.css";

const STUDENTS_PER_PAGE = 50;

const getValue = (object, keys) => {
  for (const key of keys) {
    if (
      object &&
      Object.prototype.hasOwnProperty.call(object, key) &&
      object[key] !== null &&
      object[key] !== undefined
    ) {
      return object[key];
    }
  }

  return "";
};

const toArray = (value) => {
  if (Array.isArray(value)) return value;

  if (Array.isArray(value?.students)) {
    return value.students;
  }

  if (Array.isArray(value?.student_data)) {
    return value.student_data;
  }

  if (Array.isArray(value?.data)) {
    return value.data;
  }

  if (Array.isArray(value?.records)) {
    return value.reco;
  }

  if (Array.isArray(value?.academicYears)) {
    return value.academicYears;
  }

  return [];
};

const readApiResponse = async (response) => {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) return response.json();
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { success: response.ok, message: text || "" };
  }
};

const getErrorMessage = (data, fallback) =>
  data?.message ||
  data?.error ||
  data?.detail ||
  data?.errors?.[0]?.message ||
  fallback;

const isValidCalendarDate = (year, month, day) => {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return false;
  }
  const date = new Date(y, m - 1, d);
  return (
    date.getFullYear() === y &&
    date.getMonth() === m - 1 &&
    date.getDate() === d
  );
};

// HTML <input type="date"> requires YYYY-MM-DD, while DB stores DD-MM-YYYY.
const formatDobForDateInput = (rawDob) => {
  const value = String(rawDob ?? "").trim();
  if (!value) return "";

  const isoDateTimeMatch = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})T/);
  if (isoDateTimeMatch) {
    const [, year, month, day] = isoDateTimeMatch;
    const mm = month.padStart(2, "0");
    const dd = day.padStart(2, "0");
    return isValidCalendarDate(year, mm, dd) ? `${year}-${mm}-${dd}` : "";
  }

  const normalized = value.replace(/[/.]/g, "-");

  const ymdMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymdMatch) {
    const [, year, month, day] = ymdMatch;
    const mm = month.padStart(2, "0");
    const dd = day.padStart(2, "0");
    return isValidCalendarDate(year, mm, dd) ? `${year}-${mm}-${dd}` : "";
  }

  const dmyMatch = normalized.match(/^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/);
  if (dmyMatch) {
    let [, day, month, year] = dmyMatch;
    if (year.length === 2) {
      const numYear = parseInt(year, 10);
      year = String(numYear < 50 ? 2000 + numYear : 1900 + numYear);
    }
    const dd = day.padStart(2, "0");
    const mm = month.padStart(2, "0");
    return isValidCalendarDate(year, mm, dd) ? `${year}-${mm}-${dd}` : "";
  }

  return "";
};

const formatDobForStorage = (inputDob) => {
  const value = String(inputDob ?? "").trim();
  if (!value) return "";

  const normalized = value.replace(/[/.]/g, "-");

  const ymdMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymdMatch) {
    const [, year, month, day] = ymdMatch;
    return `${day.padStart(2, "0")}-${month.padStart(2, "0")}-${year}`;
  }

  const dmyMatch = normalized.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmyMatch) {
    const [, day, month, year] = dmyMatch;
    return `${day.padStart(2, "0")}-${month.padStart(2, "0")}-${year}`;
  }

  return value;
};

const normalizeStudent = (student = {}) => {
  const rawEnabled = Boolean(
    getValue(student, [
      "editProfileEnabled",
      "studentEditEnabled",
      "profileEditEnabled",
      "isProfileEditEnabled",
      "allowProfileEdit",
    ]),
  );

  const rawType = getValue(student, ["editType"]) || "";
  const editType =
    rawType && rawType !== "none"
      ? rawType
      : rawEnabled
      ? "regno"
      : "none";

  const editProfileEnabled = rawEnabled && editType !== "none";

  return {
    id: getValue(student, ["_id", "id"]),

    name: getValue(student, ["name"]),

    registerNo: getValue(student, ["registerNo", "register_no", "regNo"]),

    admissionNo: getValue(student, ["admissionNo", "admission_no"]),

    email: getValue(student, ["email"]),

    phone: getValue(student, ["phone"]),

    department: getValue(student, ["branch"]),

    year: getValue(student, ["year"]),

    section: getValue(student, ["section"]),

    batch: getValue(student, ["batch"]),

    dob: getValue(student, ["dob"]),

    gender: getValue(student, ["gender"]),

    editType,

    editProfileEnabled,
  };
};

const getNextAcademicYear = (academicYears) => {
  if (!academicYears.length) {
    const now = new Date();

    const startYear =
      now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1;

    return `${startYear + 1}-${startYear + 2}`;
  }

  const parsedYears = academicYears
    .map((item) => {
      const value =
        typeof item === "string" ? item : item?.year || item?.academicYear;

      const match = String(value || "").match(/^(\d{4})-(\d{4})$/);

      if (!match) return null;

      return {
        value,
        start: Number(match[1]),
        end: Number(match[2]),
      };
    })
    .filter(Boolean);

  if (!parsedYears.length) {
    return "";
  }

  const latest = parsedYears.reduce((latest, current) =>
    current.start > latest.start ? current : latest,
  );

  return `${latest.start + 1}-${latest.end + 1}`;
};

const StudentProfileAccess = () => {
  const [activeTab, setActiveTab] = useState("students");

  const [selectedBatch, setSelectedBatch] = useState("");

  const [selectedDepartment, setSelectedDepartment] = useState("");

  const [selectedSection, setSelectedSection] = useState("");
  const [batchDepartmentSections, setBatchDepartmentSections] = useState([]);

  const [loadingScheduleData, setLoadingScheduleData] = useState(false);

  const [students, setStudents] = useState([]);

  const [loadingStudents, setLoadingStudents] = useState(false);

  const [studentSearch, setStudentSearch] = useState("");

  const [currentPage, setCurrentPage] = useState(1);

  const [updatingStudentId, setUpdatingStudentId] = useState(null);

  const [academicYears, setAcademicYears] = useState([]);

  const [loadingAcademicYears, setLoadingAcademicYears] = useState(false);

  const [addingAcademicYear, setAddingAcademicYear] = useState(false);

  const [newAcademicYear, setNewAcademicYear] = useState("");

  const [editingAcademicYear, setEditingAcademicYear] = useState(false);

  const [deletingAcademicYear, setDeletingAcademicYear] = useState(null);

  // Subject Management state
  const [subjectsList, setSubjectsList] = useState([]);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [savingSubjects, setSavingSubjects] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectCode, setNewSubjectCode] = useState("");
  const [editingSubjectIndex, setEditingSubjectIndex] = useState(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [editSubjectCode, setEditSubjectCode] = useState("");

  const [editTypeModal, setEditTypeModal] = useState({
    isOpen: false,
    targetStudent: null,
    isBulk: false,
  });

  // Admin direct student details edit modal state
  const [studentDetailsModal, setStudentDetailsModal] = useState({
    isOpen: false,
    student: null,
  });
  const [studentDetailsForm, setStudentDetailsForm] = useState({
    originalAdmissionNo: "",
    admissionNo: "",
    name: "",
    registerNo: "",
    email: "",
    phone: "",
    gender: "",
    dob: "",
  });
  const [savingStudentDetails, setSavingStudentDetails] = useState(false);

  const [message, setMessage] = useState("");

  const [messageType, setMessageType] = useState("");

  const showMessage = (text, type = "success") => {
    setMessage(text);
    setMessageType(type);
  };

  const closeMessage = () => {
    setMessage("");
    setMessageType("");
  };

  const fetchScheduleData = async () => {
    setLoadingScheduleData(true);

    try {
      const data = await getScheduleFormData();

      if (data?.success === false) {
        throw new Error(
          getErrorMessage(
            data,
            "Unable to load batch, department and section data.",
          ),
        );
      }

      const rows = Array.isArray(data?.data?.batchDepartmentSections)
        ? data.data.batchDepartmentSections
        : [];

      const normalizedRows = rows
        .map((item) => ({
          batch: String(item?.batch ?? "").trim(),
          department: String(item?.department ?? "").trim(),
          section: String(item?.section ?? "").trim(),
        }))
        .filter((item) => item.batch && item.department && item.section);

      setBatchDepartmentSections(normalizedRows);
    } catch (error) {
      console.error("Schedule data error:", error);
      showMessage(
        getApiErrorMessage(error, "Unable to load filter data."),
        "error",
      );
    } finally {
      setLoadingScheduleData(false);
    }
  };

  const batchOptions = useMemo(
    () =>
      [
        ...new Set(
          batchDepartmentSections.map((item) => item.batch).filter(Boolean),
        ),
      ].sort((a, b) =>
        String(a).localeCompare(String(b), undefined, { numeric: true }),
      ),
    [batchDepartmentSections],
  );

  const departmentOptions = useMemo(() => {
    const rows = selectedBatch
      ? batchDepartmentSections.filter((item) => item.batch === selectedBatch)
      : batchDepartmentSections;

    return [...new Set(rows.map((item) => item.department).filter(Boolean))].sort(
      (a, b) => String(a).localeCompare(String(b)),
    );
  }, [batchDepartmentSections, selectedBatch]);

  const sectionOptions = useMemo(() => {
    const rows = batchDepartmentSections.filter(
      (item) =>
        (!selectedBatch || item.batch === selectedBatch) &&
        (!selectedDepartment || item.department === selectedDepartment),
    );

    return [...new Set(rows.map((item) => item.section).filter(Boolean))].sort(
      (a, b) => String(a).localeCompare(String(b)),
    );
  }, [batchDepartmentSections, selectedBatch, selectedDepartment]);

  const fetchStudents = async ({ silent = false } = {}) => {
    if (!selectedBatch || !selectedDepartment || !selectedSection) {
      showMessage("Please select batch, department and section.", "error");
      return;
    }

    setLoadingStudents(true);
    setCurrentPage(1);

    try {
      const payload = {
        // "All" is represented by null so the backend can omit that filter.
        batch: selectedBatch,
        department: selectedDepartment,
        section: selectedSection,
      };

      const data = await getExistingStudents(payload);

      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to load student data."));
      }

      const normalizedStudents = toArray(data).map(normalizeStudent);

      setStudents(normalizedStudents);

      if (!silent && normalizedStudents.length === 0) {
        showMessage("No students found for the selected group.", "error");
      }
    } catch (error) {
      console.error("Student fetch error:", error);
      setStudents([]);
      showMessage(
        getApiErrorMessage(error, "Unable to load student data."),
        "error",
      );
    } finally {
      setLoadingStudents(false);
    }
  };

  const handleProfileAccessToggle = async (student, targetType = "regno") => {
    if (!student?.admissionNo) {
      showMessage(
        "Admission number is missing. Cannot update profile access.",
        "error",
      );
      return;
    }

    const nextType = targetType;
    const nextEnabled = nextType !== "none";

    setUpdatingStudentId(student.id || student.admissionNo);

    try {
      // Backend contract:
      // { students: [{ admissionNo, studentEditEnabled, editType }] }
      const data = await updateStudentProfileAccess([
        {
          admissionNo: String(student.admissionNo).trim(),
          studentEditEnabled: nextEnabled,
          editType: nextType,
        },
      ]);

      if (data?.success === false) {
        throw new Error(
          getErrorMessage(data, "Unable to update profile access."),
        );
      }

      setStudents((previous) =>
        previous.map((item) =>
          item.admissionNo === student.admissionNo
            ? { ...item, editProfileEnabled: nextEnabled, editType: nextType }
            : item,
        ),
      );

      const typeLabel =
        nextType === "regno"
          ? "Register Number only"
          : nextType === "dob_email"
          ? "DOB & Email only"
          : "Disabled";
      showMessage(
        `Profile edit for ${student.name || student.admissionNo} set to ${typeLabel}.`,
        "success",
      );
    } catch (error) {
      console.error("Profile access update error:", error);
      showMessage(
        getApiErrorMessage(error, "Unable to update profile access."),
        "error",
      );
    } finally {
      setUpdatingStudentId(null);
    }
  };

  const handleAllStudentsAccess = async (targetType) => {
    if (!students.length) return;

    const enabled = targetType !== "none" && targetType !== false;
    const resolvedType = enabled ? targetType : "none";

    const permissionList = students
      .filter((student) => student?.admissionNo)
      .map((student) => ({
        admissionNo: String(student.admissionNo).trim(),
        studentEditEnabled: enabled,
        editType: resolvedType,
      }));

    if (!permissionList.length) {
      showMessage("No students with admission numbers are available.", "error");
      return;
    }

    setUpdatingStudentId("ALL");

    try {
      const data = await updateStudentProfileAccess(permissionList);

      if (data?.success === false) {
        throw new Error(
          getErrorMessage(data, "Unable to update student permissions."),
        );
      }

      const updatedAdmissions = new Set(
        permissionList.map((item) => item.admissionNo),
      );

      setStudents((previous) =>
        previous.map((student) =>
          updatedAdmissions.has(student.admissionNo)
            ? { ...student, editProfileEnabled: enabled, editType: resolvedType }
            : student,
        ),
      );

      const typeLabel =
        resolvedType === "regno"
          ? "Register Number only"
          : resolvedType === "dob_email"
          ? "DOB & Email only"
          : "Disabled";
      showMessage(
        `All students profile access set to ${typeLabel}.`,
        "success",
      );
    } catch (error) {
      console.error("Bulk profile access update error:", error);
      showMessage(
        getApiErrorMessage(error, "Unable to update student permissions."),
        "error",
      );
    } finally {
      setUpdatingStudentId(null);
    }
  };

  const handleSelectEditType = async (selectedType) => {
    if (editTypeModal.isBulk) {
      setEditTypeModal({ isOpen: false, targetStudent: null, isBulk: false });
      await handleAllStudentsAccess(selectedType);
    } else if (editTypeModal.targetStudent) {
      const student = editTypeModal.targetStudent;
      setEditTypeModal({ isOpen: false, targetStudent: null, isBulk: false });
      await handleProfileAccessToggle(student, selectedType);
    }
  };

  const handleOpenStudentDetailsModal = (student) => {
    setStudentDetailsForm({
      originalAdmissionNo: student.admissionNo || "",
      admissionNo: student.admissionNo || "",
      name: student.name || "",
      registerNo: student.registerNo || "",
      email: student.email || "",
      phone: student.phone || "",
      gender: student.gender || "",
      dob: formatDobForDateInput(student.dob),
    });
    setStudentDetailsModal({
      isOpen: true,
      student,
    });
  };

  const handleCloseStudentDetailsModal = () => {
    if (savingStudentDetails) return;
    setStudentDetailsModal({
      isOpen: false,
      student: null,
    });
  };

  const handleStudentDetailsInputChange = (e) => {
    const { name, value } = e.target;
    setStudentDetailsForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSaveStudentDetails = async (e) => {
    e.preventDefault();
    if (!studentDetailsForm.admissionNo.trim()) {
      showMessage("Admission number cannot be empty.", "error");
      return;
    }
    if (!studentDetailsForm.name.trim()) {
      showMessage("Student name cannot be empty.", "error");
      return;
    }

    setSavingStudentDetails(true);
    try {
      const payload = {
        originalAdmissionNo: studentDetailsForm.originalAdmissionNo,
        admissionNo: studentDetailsForm.admissionNo.trim(),
        name: studentDetailsForm.name.trim(),
        registerNo: studentDetailsForm.registerNo.trim() || null,
        email: studentDetailsForm.email.trim(),
        phone: studentDetailsForm.phone.trim(),
        gender: studentDetailsForm.gender.trim(),
        dob: formatDobForStorage(studentDetailsForm.dob),
      };

      const result = await updateStudentDetailsByAdmin(payload);
      if (result.success === false) {
        throw new Error(result.message || "Failed to update student details.");
      }

      // Update student in local state
      const updatedData = result.data || {};
      const newAdmissionNo = payload.admissionNo;
      const newRegisterNo = payload.registerNo;

      setStudents((prev) =>
        prev.map((item) => {
          if (item.admissionNo === studentDetailsForm.originalAdmissionNo) {
            return {
              ...item,
              ...updatedData,
              admissionNo: newAdmissionNo,
              registerNo: newRegisterNo,
              name: payload.name,
              email: payload.email,
              phone: payload.phone,
              gender: payload.gender,
              dob: payload.dob,
            };
          }
          return item;
        }),
      );

      showMessage(result.message || "Student details updated successfully!", "success");
      handleCloseStudentDetailsModal();
    } catch (error) {
      console.error("Error saving student details:", error);
      showMessage(getApiErrorMessage(error, "Failed to update student details."), "error");
    } finally {
      setSavingStudentDetails(false);
    }
  };

  const fetchAcademicYears = async () => {
    setLoadingAcademicYears(true);

    try {
      const data = await getAcademicYear();

      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to load academic year."));
      }

      const currentYear =
        data?.data?.academicYear ||
        data?.academicYear ||
        data?.data?.year ||
        data?.year ||
        (Array.isArray(data?.data)
          ? data.data[0]?.academicYear || data.data[0]?.year
          : "") ||
        "";

      const normalizedYear = String(currentYear || "").trim();

      if (normalizedYear) {
        setAcademicYears([
          {
            id: "current",
            year: normalizedYear,
          },
        ]);

        // Always show the value stored in the backend.
        setNewAcademicYear(normalizedYear);
      } else {
        setAcademicYears([]);
        setNewAcademicYear(getNextAcademicYear([]));
      }
    } catch (error) {
      console.error("Academic year fetch error:", error);

      showMessage(
        getApiErrorMessage(error, "Unable to load academic year."),
        "error",
      );
    } finally {
      setLoadingAcademicYears(false);
    }
  };

  const handleAddAcademicYear = async () => {
    const value = newAcademicYear.trim();

    if (!/^\d{4}-\d{4}$/.test(value)) {
      showMessage("Academic year must be in YYYY-YYYY format.", "error");
      return;
    }

    const [startYear, endYear] = value.split("-").map(Number);

    if (endYear !== startYear + 1) {
      showMessage("Invalid academic year. Example: 2026-2027.", "error");
      return;
    }

    setAddingAcademicYear(true);

    try {
      const data = await updateAcademicYear(value);

      if (data?.success === false) {
        throw new Error(
          getErrorMessage(data, "Unable to update academic year."),
        );
      }

      const updatedYear =
        data?.data?.academicYear || data?.academicYear || value;

      // Immediately update the UI with backend response.
      setAcademicYears([
        {
          id: "current",
          year: String(updatedYear).trim(),
        },
      ]);

      setNewAcademicYear(String(updatedYear).trim());

      showMessage(
        `Academic year updated to ${String(updatedYear).trim()}.`,
        "success",
      );

      setEditingAcademicYear(false);
    } catch (error) {
      console.error("Academic year update error:", error);

      showMessage(
        getApiErrorMessage(error, "Unable to update academic year."),
        "error",
      );
    } finally {
      setAddingAcademicYear(false);
    }
  };

  const fetchSubjects = async () => {
    setLoadingSubjects(true);
    try {
      const data = await getSubjects();
      const list = Array.isArray(data?.data) ? data.data : (data?.data?.subjects || []);
      if (list && list.length > 0) {
        setSubjectsList(list);
      } else {
        setSubjectsList([
          { subjectName: "COMMUNICATIVE ENGLISH LABORATORY", subjectCode: "23EN102L" },
          { subjectName: "TECHNICAL ENGLISH LABORATORY", subjectCode: "23EN104L" },
        ]);
      }
    } catch (error) {
      console.error("Subject fetch error:", error);
      setSubjectsList([
        { subjectName: "COMMUNICATIVE ENGLISH LABORATORY", subjectCode: "23EN102L" },
        { subjectName: "TECHNICAL ENGLISH LABORATORY", subjectCode: "23EN104L" },
      ]);
    } finally {
      setLoadingSubjects(false);
    }
  };

  const handleAddSubject = async () => {
    const name = newSubjectName.trim().toUpperCase();
    const code = newSubjectCode.trim().toUpperCase();

    if (!name) {
      showMessage("Please enter a subject name.", "error");
      return;
    }
    if (!code) {
      showMessage("Please enter a subject code.", "error");
      return;
    }

    const alreadyExists = subjectsList.some(
      (s) => s.subjectCode.toUpperCase() === code || s.subjectName.toUpperCase() === name,
    );
    if (alreadyExists) {
      showMessage("A subject with this name or code already exists.", "error");
      return;
    }

    const updatedList = [...subjectsList, { subjectName: name, subjectCode: code }];
    setSavingSubjects(true);
    try {
      const data = await updateSubjects(updatedList);
      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to add subject."));
      }
      setSubjectsList(data?.data || updatedList);
      setNewSubjectName("");
      setNewSubjectCode("");
      showMessage(`Subject "${name}" added successfully.`, "success");
    } catch (error) {
      console.error("Add subject error:", error);
      showMessage(getApiErrorMessage(error, "Failed to add subject."), "error");
    } finally {
      setSavingSubjects(false);
    }
  };

  const handleSaveEditSubject = async (index) => {
    const name = editSubjectName.trim().toUpperCase();
    const code = editSubjectCode.trim().toUpperCase();

    if (!name) {
      showMessage("Please enter a subject name.", "error");
      return;
    }
    if (!code) {
      showMessage("Please enter a subject code.", "error");
      return;
    }

    const duplicate = subjectsList.some(
      (s, i) =>
        i !== index &&
        (s.subjectCode.toUpperCase() === code || s.subjectName.toUpperCase() === name),
    );
    if (duplicate) {
      showMessage("Another subject with this name or code already exists.", "error");
      return;
    }

    const updatedList = subjectsList.map((item, i) =>
      i === index ? { subjectName: name, subjectCode: code } : item,
    );

    setSavingSubjects(true);
    try {
      const data = await updateSubjects(updatedList);
      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to update subject."));
      }
      setSubjectsList(data?.data || updatedList);
      setEditingSubjectIndex(null);
      showMessage(`Subject updated successfully.`, "success");
    } catch (error) {
      console.error("Save subject error:", error);
      showMessage(getApiErrorMessage(error, "Failed to update subject."), "error");
    } finally {
      setSavingSubjects(false);
    }
  };

  const handleDeleteSubject = async (index) => {
    if (subjectsList.length <= 1) {
      showMessage("At least one subject is required in the platform.", "error");
      return;
    }

    const target = subjectsList[index];
    const updatedList = subjectsList.filter((_, i) => i !== index);

    setSavingSubjects(true);
    try {
      const data = await updateSubjects(updatedList);
      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to delete subject."));
      }
      setSubjectsList(data?.data || updatedList);
      if (editingSubjectIndex === index) {
        setEditingSubjectIndex(null);
      }
      showMessage(`Subject "${target.subjectName}" removed.`, "success");
    } catch (error) {
      console.error("Delete subject error:", error);
      showMessage(getApiErrorMessage(error, "Failed to delete subject."), "error");
    } finally {
      setSavingSubjects(false);
    }
  };

  const handleResetDefaultSubjects = async () => {
    const defaults = [
      { subjectName: "COMMUNICATIVE ENGLISH LABORATORY", subjectCode: "23EN102L" },
      { subjectName: "TECHNICAL ENGLISH LABORATORY", subjectCode: "23EN104L" },
    ];

    setSavingSubjects(true);
    try {
      const data = await updateSubjects(defaults);
      if (data?.success === false) {
        throw new Error(getErrorMessage(data, "Unable to reset subjects."));
      }
      setSubjectsList(data?.data || defaults);
      setEditingSubjectIndex(null);
      showMessage("Subjects reset to default curriculum subjects.", "success");
    } catch (error) {
      console.error("Reset subjects error:", error);
      showMessage(getApiErrorMessage(error, "Failed to reset subjects."), "error");
    } finally {
      setSavingSubjects(false);
    }
  };

  useEffect(() => {
    fetchScheduleData();
    fetchAcademicYears();
    fetchSubjects();
  }, []);

  const handleBatchChange = (batch) => {
    setSelectedBatch(batch);

    setSelectedDepartment("");

    setSelectedSection("");

    setStudents([]);

    setStudentSearch("");

    setCurrentPage(1);
  };

  const handleDepartmentChange = (department) => {
    setSelectedDepartment(department);

    setSelectedSection("");

    setStudents([]);

    setStudentSearch("");

    setCurrentPage(1);
  };

  const handleSectionChange = (section) => {
    setSelectedSection(section);

    setStudents([]);

    setStudentSearch("");

    setCurrentPage(1);
  };

  const filteredStudents = useMemo(() => {
    const search = studentSearch.trim().toLowerCase();

    if (!search) {
      return students;
    }

    return students.filter(
      (student) =>
        String(student.name || "")
          .toLowerCase()
          .includes(search) ||
        String(student.registerNo || "")
          .toLowerCase()
          .includes(search) ||
        String(student.admissionNo || "")
          .toLowerCase()
          .includes(search) ||
        String(student.email || "")
          .toLowerCase()
          .includes(search),
    );
  }, [students, studentSearch]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE),
  );

  const paginatedStudents = filteredStudents.slice(
    (currentPage - 1) * STUDENTS_PER_PAGE,

    currentPage * STUDENTS_PER_PAGE,
  );

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  return (
    <div className="profile-access-page">
      <div className="profile-access-container">
        <header className="profile-access-header">
          <div className="header-brand">
            <div className="header-icon-box">
              <ShieldCheck size={27} strokeWidth={2.1} />
            </div>

            <div>
              <h1>Admin Controls</h1>

              <p>
                Manage student profile access, academic year, and examination
                subjects.
              </p>
            </div>
          </div>

          <div className="header-academic-year-widget">
            {loadingAcademicYears ? (
              <div className="academic-direct-loading header-academic-loading">
                <span className="button-spinner" />
                Loading academic year...
              </div>
            ) : !editingAcademicYear ? (
              <div className="academic-direct-view header-academic-view">
                <div className="academic-direct-left">
                  <div className="academic-direct-icon">
                    <CalendarDays size={19} />
                  </div>

                  <div className="academic-direct-content">
                    <span className="academic-direct-label">
                      Current Academic Year
                    </span>

                    <strong className="academic-direct-value">
                      {newAcademicYear || "Not configured"}
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="academic-direct-edit-button"
                  onClick={() => {
                    setEditingAcademicYear(true);
                  }}
                  disabled={addingAcademicYear}
                  title="Edit academic year"
                  aria-label="Edit academic year"
                >
                  <Pencil size={16} />
                </button>
              </div>
            ) : (
              <div className="academic-direct-edit header-academic-edit">
                <div className="academic-direct-left">
                  <div className="academic-direct-icon">
                    <CalendarDays size={19} />
                  </div>

                  <div className="academic-direct-content">
                    <span className="academic-direct-label">
                      Edit Academic Year
                    </span>

                    <div className="academic-direct-input-wrapper">
                      <input
                        autoFocus
                        type="text"
                        value={newAcademicYear}
                        placeholder="2026-2027"
                        maxLength={9}
                        inputMode="numeric"
                        aria-label="Academic year"
                        onChange={(event) => {
                          const value = event.target.value.replace(
                            /[^0-9-]/g,
                            "",
                          );

                          setNewAcademicYear(value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            handleAddAcademicYear();
                          }

                          if (event.key === "Escape") {
                            setEditingAcademicYear(false);
                            fetchAcademicYears();
                          }
                        }}
                      />
                    </div>

                    <small>Format: YYYY-YYYY</small>
                  </div>
                </div>

                <div className="academic-direct-actions">
                  <button
                    type="button"
                    className="academic-direct-cancel"
                    onClick={() => {
                      setEditingAcademicYear(false);
                      fetchAcademicYears();
                    }}
                    disabled={addingAcademicYear}
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    className="academic-direct-update"
                    disabled={addingAcademicYear || !newAcademicYear.trim()}
                    onClick={handleAddAcademicYear}
                  >
                    {addingAcademicYear ? (
                      <>
                        <span className="button-spinner" />
                        Updating...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 size={15} />
                        Update Academic Year
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <nav className="admin-controls-tabs" aria-label="Admin Controls Sections">
          <button
            type="button"
            className={`admin-control-tab ${activeTab === "students" ? "active" : ""}`}
            onClick={() => setActiveTab("students")}
          >
            <Users size={17} />
            <span>Student Management</span>
            {students.length > 0 && (
              <span className="admin-tab-badge">{students.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`admin-control-tab ${activeTab === "subjects" ? "active" : ""}`}
            onClick={() => setActiveTab("subjects")}
          >
            <BookOpen size={17} />
            <span>Subject Management</span>
            {subjectsList.length > 0 && (
              <span className="admin-tab-badge">{subjectsList.length}</span>
            )}
          </button>
        </nav>

        {activeTab === "students" && (
          <>

        <section className="access-card filter-card">
          <div className="section-heading">
            <div className="section-heading-icon">
              <Filter size={19} />
            </div>

            <div>
              <h2>Select Student Details</h2>

              <p>
                Choose batch, department and section to manage student profile
                access.
              </p>
            </div>
          </div>

          <div className="filter-grid">
            {/* BATCH */}

            <div className="filter-field">
              <label>Batch</label>

              <ThemeDropdown
                icon={GraduationCap}
                value={selectedBatch}
                options={batchOptions}
                onChange={handleBatchChange}
                placeholder="Select Batch"
                loading={loadingScheduleData}
                disabled={loadingScheduleData}
              />
            </div>

            {/* DEPARTMENT */}

            <div className="filter-field">
              <label>Department</label>

              <ThemeDropdown
                icon={Building2}
                value={selectedDepartment}
                options={departmentOptions}
                onChange={handleDepartmentChange}
                placeholder="Select Branch"
                loading={loadingScheduleData}
                disabled={!selectedBatch || loadingScheduleData}
              />
            </div>

            {/* SECTION */}

            <div className="filter-field">
              <label>Section</label>

              <ThemeDropdown
                icon={Users}
                value={selectedSection}
                options={sectionOptions}
                onChange={handleSectionChange}
                placeholder="Select Section"
                loading={loadingScheduleData}
                disabled={
                  !selectedBatch || !selectedDepartment || loadingScheduleData
                }
              />
            </div>

            {/* VIEW BUTTON */}

            <button
              type="button"
              className="load-students-button"
              disabled={
                loadingStudents ||
                loadingScheduleData ||
                !selectedBatch ||
                !selectedDepartment ||
                !selectedSection
              }
              onClick={() => fetchStudents()}
            >
              {loadingStudents ? (
                <>
                  <span className="button-spinner" />
                  Loading...
                </>
              ) : (
                <>
                  <UserCheck size={18} />
                  Manage Students
                </>
              )}
            </button>
          </div>
        </section>

        <section className="access-card student-card">
          <div className="student-card-header">
            <div className="section-heading">
              <div className="section-heading-icon">
                <Users size={19} />
              </div>

              <div>
                <h2>Student Profile Management</h2>

                <p>Enable or disable Edit Profile for individual students.</p>
              </div>
            </div>

            {students.length > 0 && (
              <button
                type="button"
                className="refresh-button"
                onClick={() =>
                  fetchStudents({
                    silent: true,
                  })
                }
                disabled={loadingStudents}
                title="Refresh students"
              >
                <RefreshCw
                  size={17}
                  className={loadingStudents ? "refresh-spin" : ""}
                />
              </button>
            )}
          </div>

          {/* SEARCH */}

          {students.length > 0 && (
            <div className="student-toolbar">
              <div className="student-search">
                <Search size={18} />

                <input
                  type="text"
                  value={studentSearch}
                  placeholder="Search name, register no, admission no or email..."
                  onChange={(event) => {
                    setStudentSearch(event.target.value);

                    setCurrentPage(1);
                  }}
                />

                {studentSearch && (
                  <button
                    type="button"
                    className="clear-search"
                    onClick={() => {
                      setStudentSearch("");

                      setCurrentPage(1);
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <div className="student-bulk-actions">
                <button
                  type="button"
                  className="bulk-access-button enable-all"
                  disabled={
                    loadingStudents ||
                    updatingStudentId !== null ||
                    students.length === 0
                  }
                  onClick={() =>
                    setEditTypeModal({
                      isOpen: true,
                      targetStudent: null,
                      isBulk: true,
                    })
                  }
                >
                  <CheckCircle2 size={15} />
                  ENABLE ALL
                </button>

                <button
                  type="button"
                  className="bulk-access-button disable-all"
                  disabled={
                    loadingStudents ||
                    updatingStudentId !== null ||
                    students.length === 0
                  }
                  onClick={() => handleAllStudentsAccess("none")}
                >
                  <XCircle size={15} />
                  DISABLE ALL
                </button>
              </div>

              <div className="student-summary">
                <Users size={15} />

                <strong>{filteredStudents.length}</strong>

                <span>Students</span>
              </div>
            </div>
          )}

          {/* TABLE */}

          {students.length > 0 ? (
            <>
              <div className="student-table-wrapper">
                <table className="access-table">
                  <thead>
                    <tr>
                      <th>S.NO</th>

                      <th>STUDENT</th>

                      <th>REGISTER NO.</th>

                      <th>ADMISSION NO.</th>

                      <th>DEPARTMENT</th>

                      <th>SECTION</th>

                      <th>BATCH</th>

                      <th>PROFILE ACCESS</th>

                      <th style={{ textAlign: "center" }}>ACTION</th>
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedStudents.length > 0 ? (
                      paginatedStudents.map((student, index) => {
                        const updating = updatingStudentId === student.id;

                        return (
                          <tr
                            key={
                              student.id ||
                              student.admissionNo ||
                              `${student.name}-${index}`
                            }
                          >
                            {/* S.NO */}

                            <td>
                              <span className="serial-number">
                                {(currentPage - 1) * STUDENTS_PER_PAGE +
                                  index +
                                  1}
                              </span>
                            </td>

                            {/* STUDENT */}

                            <td>
                              <div className="student-identity">
                                <div className="student-info">
                                  <strong>{student.name || "-"}</strong>

                                  <span>{student.email || "No email"}</span>
                                </div>
                              </div>
                            </td>

                            {/* REGISTER */}

                            <td>
                              <span className="register-chip">
                                {student.registerNo || "-"}
                              </span>
                            </td>

                            {/* ADMISSION */}

                            <td>
                              <span className="normal-cell">
                                {student.admissionNo || "-"}
                              </span>
                            </td>

                            {/* DEPARTMENT */}

                            <td>
                              <span className="department-chip">
                                {student.department ||
                                  selectedDepartment ||
                                  "-"}
                              </span>
                            </td>

                            {/* SECTION */}

                            <td>
                              <span className="section-chip">
                                {student.section || selectedSection || "-"}
                              </span>
                            </td>

                            {/* BATCH */}

                            <td>
                              <span className="batch-chip">
                                {student.batch || selectedBatch || "-"}
                              </span>
                            </td>

                            {/* ACCESS */}

                            <td>
                              <div className="access-control">
                                <div
                                  className={`access-status ${
                                    student.editProfileEnabled
                                      ? student.editType === "dob_email"
                                        ? "enabled dob-type"
                                        : "enabled regno-type"
                                      : "disabled"
                                  }`}
                                  onClick={() => {
                                    setEditTypeModal({
                                      isOpen: true,
                                      targetStudent: student,
                                      isBulk: false,
                                    });
                                  }}
                                  title={
                                    student.editProfileEnabled
                                      ? `Click to change permissions (${
                                          student.editType === "dob_email"
                                            ? "DOB & Email"
                                            : "Reg No"
                                        })`
                                      : "Click to choose edit mode and enable"
                                  }
                                  style={{ cursor: "pointer" }}
                                >
                                  {student.editProfileEnabled ? (
                                    <>
                                      <CheckCircle2 size={14} />
                                      <span>
                                        {student.editType === "dob_email"
                                          ? "DOB & Email"
                                          : "Reg No"}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <XCircle size={14} />
                                      <span>Disabled</span>
                                    </>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  className={`profile-toggle ${
                                    student.editProfileEnabled ? "active" : ""
                                  } ${updating ? "updating" : ""}`}
                                  disabled={updating}
                                  onClick={() => {
                                    if (student.editProfileEnabled) {
                                      handleProfileAccessToggle(student, "none");
                                    } else {
                                      setEditTypeModal({
                                        isOpen: true,
                                        targetStudent: student,
                                        isBulk: false,
                                      });
                                    }
                                  }}
                                  aria-label={
                                    student.editProfileEnabled
                                      ? "Disable Edit Profile"
                                      : "Enable Edit Profile"
                                  }
                                  title={
                                    student.editProfileEnabled
                                      ? "Click to disable Edit Profile"
                                      : "Click to enable Edit Profile"
                                  }
                                >
                                  <span className="toggle-track">
                                    <span className="toggle-thumb">
                                      {updating ? (
                                        <span className="mini-spinner" />
                                      ) : student.editProfileEnabled ? (
                                        <CheckCircle2 size={13} />
                                      ) : (
                                        <Power size={13} />
                                      )}
                                    </span>
                                  </span>
                                </button>
                              </div>
                            </td>

                            {/* ACTION: EDIT DETAILS */}
                            <td style={{ textAlign: "center" }}>
                              <button
                                type="button"
                                className="student-edit-action-btn"
                                onClick={() => handleOpenStudentDetailsModal(student)}
                                title={`Edit details for ${student.name || "Student"}`}
                                aria-label="Edit student details"
                              >
                                <Pencil size={15} />
                                <span>Edit</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan="9" className="no-results">
                          <Search size={32} />

                          <strong>No students found</strong>

                          <span>Try another search term.</span>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* PAGINATION */}

              {filteredStudents.length > 0 && (
                <div className="pagination">
                  <div className="pagination-info">
                    Showing{" "}
                    <strong>{(currentPage - 1) * STUDENTS_PER_PAGE + 1}</strong>
                    {" - "}
                    <strong>
                      {Math.min(
                        currentPage * STUDENTS_PER_PAGE,
                        filteredStudents.length,
                      )}
                    </strong>
                    {" of "}
                    <strong>{filteredStudents.length}</strong>
                  </div>

                  <div className="pagination-controls">
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() =>
                        setCurrentPage((page) => Math.max(1, page - 1))
                      }
                    >
                      <ChevronLeft size={17} />
                      Previous
                    </button>

                    <span className="page-number">
                      {currentPage}

                      <span>/</span>

                      {totalPages}
                    </span>

                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() =>
                        setCurrentPage((page) => Math.min(totalPages, page + 1))
                      }
                    >
                      Next
                      <ChevronRight size={17} />
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="student-empty-state">
              <div className="empty-icon">
                <UserCheck size={34} />
              </div>

              <h3>Select a Student Group</h3>

              <p>
                Select batch, department and section above, then click Manage
                Students.
              </p>
            </div>
          )}
        </section>

        <div className="security-footer">
          <ShieldCheck size={16} />

          <span>
            Only administrators can change student profile access permissions.
          </span>
        </div>
          </>
        )}

        {/* SUBJECT MANAGEMENT SECTION */}
        {activeTab === "subjects" && (
        <section className="access-card academic-card subject-card-section">
          <div className="academic-header">
            <div className="section-heading">
              <div className="section-heading-icon subject-icon">
                <BookOpen size={19} />
              </div>

              <div>
                <h2>Subject Management</h2>
                <p>Manage examination subjects. Add, edit, or delete subjects available for scheduling.</p>
              </div>
            </div>

            <button
              type="button"
              className="subject-reset-button"
              onClick={handleResetDefaultSubjects}
              disabled={savingSubjects || loadingSubjects}
              title="Reset to default subjects"
            >
              <RotateCcw size={14} />
              <span>Reset Defaults</span>
            </button>
          </div>

          <div className="subject-management-body">
            {loadingSubjects ? (
              <div className="academic-direct-loading">
                <span className="button-spinner" />
                Loading subjects...
              </div>
            ) : (
              <>
                {/* SUBJECTS LIST */}
                <div className="subject-list">
                  {subjectsList.map((sub, index) => {
                    const isEditing = editingSubjectIndex === index;
                    return (
                      <div key={index} className={`subject-item-card ${isEditing ? "editing" : ""}`}>
                        {isEditing ? (
                          <div className="subject-edit-inline">
                            <div className="subject-edit-inputs">
                              <div className="subject-input-group">
                                <label>Subject Name</label>
                                <input
                                  type="text"
                                  value={editSubjectName}
                                  placeholder="e.g. COMMUNICATIVE ENGLISH LABORATORY"
                                  onChange={(e) => setEditSubjectName(e.target.value)}
                                  autoFocus
                                />
                              </div>
                              <div className="subject-input-group subject-code-group">
                                <label>Subject Code</label>
                                <input
                                  type="text"
                                  value={editSubjectCode}
                                  placeholder="e.g. 23EN102L"
                                  onChange={(e) => setEditSubjectCode(e.target.value)}
                                />
                              </div>
                            </div>
                            <div className="subject-edit-actions">
                              <button
                                type="button"
                                className="subject-cancel-btn"
                                onClick={() => setEditingSubjectIndex(null)}
                                disabled={savingSubjects}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="subject-save-btn"
                                onClick={() => handleSaveEditSubject(index)}
                                disabled={savingSubjects || !editSubjectName.trim() || !editSubjectCode.trim()}
                              >
                                {savingSubjects ? "Saving..." : "Save"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="subject-display-row">
                            <div className="subject-info-col">
                              <span className="subject-name-text">{sub.subjectName}</span>
                              <span className="subject-code-badge">{sub.subjectCode}</span>
                            </div>
                            <div className="subject-action-btns">
                              <button
                                type="button"
                                className="subject-edit-icon-btn"
                                title="Edit subject"
                                onClick={() => {
                                  setEditingSubjectIndex(index);
                                  setEditSubjectName(sub.subjectName);
                                  setEditSubjectCode(sub.subjectCode);
                                }}
                                disabled={savingSubjects}
                              >
                                <Pencil size={15} />
                              </button>
                              <button
                                type="button"
                                className="subject-delete-icon-btn"
                                title="Delete subject"
                                onClick={() => handleDeleteSubject(index)}
                                disabled={savingSubjects}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* ADD NEW SUBJECT FORM */}
                <div className="subject-add-container">
                  <h4 className="subject-add-title">
                    <Plus size={16} />
                    <span>Add New Subject</span>
                  </h4>
                  <div className="subject-add-form">
                    <div className="subject-add-field flex-2">
                      <label>Subject Name</label>
                      <input
                        type="text"
                        placeholder="e.g. ADVANCED ENGLISH LABORATORY"
                        value={newSubjectName}
                        onChange={(e) => setNewSubjectName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddSubject();
                        }}
                      />
                    </div>
                    <div className="subject-add-field flex-1">
                      <label>Subject Code</label>
                      <input
                        type="text"
                        placeholder="e.g. 23EN106L"
                        value={newSubjectCode}
                        onChange={(e) => setNewSubjectCode(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleAddSubject();
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      className="subject-add-submit-btn"
                      onClick={handleAddSubject}
                      disabled={savingSubjects || !newSubjectName.trim() || !newSubjectCode.trim()}
                    >
                      {savingSubjects ? (
                        <>
                          <span className="button-spinner" />
                          Adding...
                        </>
                      ) : (
                        <>
                          <Plus size={15} />
                          Add Subject
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
        )}
      </div>

      {/* EDIT TYPE SELECTION MODAL */}
      {editTypeModal.isOpen && (
        <div
          className="edit-type-modal-overlay"
          onClick={() =>
            setEditTypeModal({
              isOpen: false,
              targetStudent: null,
              isBulk: false,
            })
          }
        >
          <div
            className="edit-type-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="edit-type-modal-header">
              <div className="modal-title-box">
                <div className="modal-title-icon-badge">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h3>
                    {editTypeModal.isBulk
                      ? `Enable Edit Profile (${students.length} Students)`
                      : `Enable Edit: ${editTypeModal.targetStudent?.name || "Student"}`}
                  </h3>
                  <p>
                    {editTypeModal.isBulk
                      ? "Select which fields will be editable on student dashboards."
                      : `Reg No: ${editTypeModal.targetStudent?.registerNo || "-"} | Admission No: ${editTypeModal.targetStudent?.admissionNo || "-"}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() =>
                  setEditTypeModal({
                    isOpen: false,
                    targetStudent: null,
                    isBulk: false,
                  })
                }
              >
                <X size={18} />
              </button>
            </div>

            <div className="edit-type-modal-body">
              <p className="modal-instructions">
                Select which profile information the student is allowed to edit:
              </p>

              <div className="edit-options-grid">
                {/* OPTION 1: REG NO */}
                <div
                  className={`edit-option-card ${
                    !editTypeModal.isBulk &&
                    editTypeModal.targetStudent?.editProfileEnabled &&
                    editTypeModal.targetStudent?.editType === "regno"
                      ? "current-active"
                      : ""
                  }`}
                  onClick={() => handleSelectEditType("regno")}
                >
                  <div className="option-icon-wrap regno-icon">
                    <UserCheck size={26} />
                  </div>
                  <div className="option-content">
                    <div className="option-header-row">
                      <h4>1. Register Number Only</h4>
                      {!editTypeModal.isBulk &&
                        editTypeModal.targetStudent?.editProfileEnabled &&
                        editTypeModal.targetStudent?.editType === "regno" && (
                          <span className="current-badge">Currently Active</span>
                        )}
                    </div>
                    <p>
                      Permits student to edit <strong>Register Number</strong> only.
                      DOB, Email, and other profile fields remain disabled.
                    </p>
                    <button
                      type="button"
                      className="option-action-btn select-regno"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectEditType("regno");
                      }}
                    >
                      <CheckCircle2 size={14} />
                      Enable Register No
                    </button>
                  </div>
                </div>

                {/* OPTION 2: DOB & EMAIL */}
                <div
                  className={`edit-option-card ${
                    !editTypeModal.isBulk &&
                    editTypeModal.targetStudent?.editProfileEnabled &&
                    editTypeModal.targetStudent?.editType === "dob_email"
                      ? "current-active"
                      : ""
                  }`}
                  onClick={() => handleSelectEditType("dob_email")}
                >
                  <div className="option-icon-wrap dob-icon">
                    <CalendarDays size={26} />
                  </div>
                  <div className="option-content">
                    <div className="option-header-row">
                      <h4>2. Date of Birth & Email Only</h4>
                      {!editTypeModal.isBulk &&
                        editTypeModal.targetStudent?.editProfileEnabled &&
                        editTypeModal.targetStudent?.editType === "dob_email" && (
                          <span className="current-badge">Currently Active</span>
                        )}
                    </div>
                    <p>
                      Permits student to edit <strong>DOB</strong> and <strong>Email</strong> only.
                      Register number and other profile fields remain disabled.
                    </p>
                    <button
                      type="button"
                      className="option-action-btn select-dob"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectEditType("dob_email");
                      }}
                    >
                      <CheckCircle2 size={14} />
                      Enable DOB & Email
                    </button>
                  </div>
                </div>
              </div>

              <div className="modal-note-box">
                <AlertCircle size={15} />
                <span>
                  First-time login flow is completely unaffected. Once the student saves permitted changes from their dashboard, edit access automatically locks.
                </span>
              </div>
            </div>

            <div className="edit-type-modal-footer">
              {!editTypeModal.isBulk &&
                editTypeModal.targetStudent?.editProfileEnabled && (
                  <button
                    type="button"
                    className="modal-disable-btn"
                    onClick={() => {
                      const student = editTypeModal.targetStudent;
                      setEditTypeModal({
                        isOpen: false,
                        targetStudent: null,
                        isBulk: false,
                      });
                      handleProfileAccessToggle(student, "none");
                    }}
                  >
                    <XCircle size={15} />
                    Disable Profile Access
                  </button>
                )}
              <button
                type="button"
                className="modal-cancel-btn"
                onClick={() =>
                  setEditTypeModal({
                    isOpen: false,
                    targetStudent: null,
                    isBulk: false,
                  })
                }
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN EDIT STUDENT DETAILS MODAL */}
      {studentDetailsModal.isOpen && (
        <div
          className="edit-type-modal-overlay"
          onClick={handleCloseStudentDetailsModal}
        >
          <div
            className="student-details-edit-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="student-details-modal-header">
              <div className="modal-title-box">
                <div className="modal-title-icon-badge admin-edit-badge">
                  <Pencil size={22} />
                </div>
                <div>
                  <h3>Edit Student Details</h3>
                  <p>
                    {studentDetailsModal.student?.name} &bull; Admission No: {studentDetailsModal.student?.admissionNo}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={handleCloseStudentDetailsModal}
                disabled={savingStudentDetails}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveStudentDetails} className="student-details-modal-form">
              <div className="student-details-form-grid">
                {/* ADMISSION NO */}
                <div className="form-group">
                  <label htmlFor="edit_admissionNo">
                    Admission No <span className="required-star">*</span>
                  </label>
                  <input
                    id="edit_admissionNo"
                    type="text"
                    name="admissionNo"
                    value={studentDetailsForm.admissionNo}
                    onChange={handleStudentDetailsInputChange}
                    placeholder="e.g. 21CS001"
                    disabled={savingStudentDetails}
                    required
                  />
                  <span className="field-hint">
                    Used as username fallback if Register No is empty.
                  </span>
                </div>

                {/* NAME */}
                <div className="form-group">
                  <label htmlFor="edit_name">
                    Full Name <span className="required-star">*</span>
                  </label>
                  <input
                    id="edit_name"
                    type="text"
                    name="name"
                    value={studentDetailsForm.name}
                    onChange={handleStudentDetailsInputChange}
                    placeholder="Student full name"
                    disabled={savingStudentDetails}
                    required
                  />
                </div>

                {/* REGISTER NO */}
                <div className="form-group">
                  <label htmlFor="edit_registerNo">Register No</label>
                  <input
                    id="edit_registerNo"
                    type="text"
                    name="registerNo"
                    value={studentDetailsForm.registerNo}
                    onChange={handleStudentDetailsInputChange}
                    placeholder="e.g. 312321104001"
                    disabled={savingStudentDetails}
                  />
                  <span className="field-hint">
                    When provided, Register No becomes the student's username.
                  </span>
                </div>

                {/* EMAIL */}
                <div className="form-group">
                  <label htmlFor="edit_email">Email</label>
                  <input
                    id="edit_email"
                    type="email"
                    name="email"
                    value={studentDetailsForm.email}
                    onChange={handleStudentDetailsInputChange}
                    placeholder="student@example.com"
                    disabled={savingStudentDetails}
                  />
                </div>

                {/* PHONE */}
                <div className="form-group">
                  <label htmlFor="edit_phone">Phone</label>
                  <input
                    id="edit_phone"
                    type="tel"
                    name="phone"
                    value={studentDetailsForm.phone}
                    onChange={handleStudentDetailsInputChange}
                    placeholder="10-digit mobile number"
                    disabled={savingStudentDetails}
                  />
                </div>

                {/* GENDER */}
                <div className="form-group">
                  <label htmlFor="edit_gender">Gender</label>
                  <select
                    id="edit_gender"
                    name="gender"
                    value={studentDetailsForm.gender}
                    onChange={handleStudentDetailsInputChange}
                    disabled={savingStudentDetails}
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>

                {/* DOB (CALENDAR PICKER) */}
                <div className="form-group">
                  <label htmlFor="edit_dob">Date of Birth (Calendar)</label>
                  <input
                    id="edit_dob"
                    type="date"
                    name="dob"
                    value={studentDetailsForm.dob}
                    onChange={handleStudentDetailsInputChange}
                    disabled={savingStudentDetails}
                  />
                  <span className="field-hint">
                    Saved as DD-MM-YYYY. Also serves as student's default password.
                  </span>
                </div>

                {/* USERNAME PREVIEW */}
                <div className="form-group">
                  <label>Effective Username</label>
                  <input
                    type="text"
                    value={
                      studentDetailsForm.registerNo && studentDetailsForm.registerNo.trim()
                        ? studentDetailsForm.registerNo.trim()
                        : studentDetailsForm.admissionNo.trim() || "-"
                    }
                    disabled
                    className="disabled-preview-input"
                  />
                  <span className="field-hint">
                    Automatically assigned: uses Register No if present, else Admission No.
                  </span>
                </div>
              </div>

              {/* MODAL ACTIONS */}
              <div className="student-details-modal-footer">
                <button
                  type="button"
                  className="modal-cancel-btn"
                  onClick={handleCloseStudentDetailsModal}
                  disabled={savingStudentDetails}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="modal-save-btn"
                  disabled={savingStudentDetails}
                >
                  {savingStudentDetails ? "Saving..." : "Save Details"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {message && (
        <div className="access-message-overlay" onClick={closeMessage}>
          <div
            className={`access-message ${
              messageType === "success" ? "success" : "error"
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="message-icon">
              {messageType === "success" ? (
                <CheckCircle2 size={27} />
              ) : (
                <AlertCircle size={27} />
              )}
            </div>

            <div className="message-content">
              <strong>
                {messageType === "success" ? "Success" : "Something went wrong"}
              </strong>

              <p>{message}</p>
            </div>

            <button
              type="button"
              onClick={closeMessage}
              className="message-close"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentProfileAccess;

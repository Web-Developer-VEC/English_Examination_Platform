import { useState, useRef, useEffect, useMemo } from "react";
import { toast, ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { getScheduleFormData, scheduleExam } from "../../services/adminService";
import { getApiErrorMessage } from "../../utils/apiError";
import { getAdminSession, getSubjectDetails } from "../../utils/helpers";
import {
  ClipboardClock,
  GraduationCap,
  ShieldCheck,
  Building2,
  Users,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  Clock3,
  Clock4,
  BadgeCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  X,
  Undo2,
  CalendarRange,
  Layers,
  AlertCircle,
  Loader2,
  Search,
} from "lucide-react";
import ThemeDropdown from "../../components/common/ThemeDropDown";

// PROJECT COLOR TOKENS
export const colors = {
  primary: "#FFFFFF",
  secondary: "#FDCC03",
  accent: "#800000",
  text: "#000000",
  gray: "#808080",

  darkPrimary: "#1A1A1A",
  darkSecondary: "#D4AF37",
  darkAccent: "#70C1FF",
  darkText: "#F0F0F0",
  darkSurface: "#212121",
  darkBorder: "#1A202C",
};

const CATEGORY_OPTIONS = ["Normal", "Retest", "University"];

const SEMESTER_OPTIONS = ["Odd", "Even"];
const CIE_OPTIONS = ["I", "II", "III"];
const RETEST_CIE_OPTIONS = ["I", "II", "III", "University"];
// 12-hour clock face values
const HOUR_VALUES = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTE_VALUES = Array.from({ length: 12 }, (_, i) => i * 5); // 0,5,...,55
const PERIOD_OPTIONS = ["AM", "PM"];

// SHARED STYLES
const labelClasses = "mb-1.5 block text-sm font-semibold text-[#000000]";

const boxClasses =
  "w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-9 text-sm text-[#000000] placeholder:text-[#9CA3AF] shadow-sm outline-none transition focus:border-[#FDCC03] focus:ring-2 focus:ring-[#FDCC03]/40";

const iconLeftClasses =
  "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]";
const cardClasses =
  "rounded-2xl border border-gray-200 bg-[#F4F5F7] shadow-[0_4px_20px_rgba(0,0,0,0.15)] p-5";

// Shared "ThemeDropdown" look for the custom multi-select triggers/panels below,
// so they read as the same family of control as ThemeDropdown itself.
const dropdownTriggerClasses = (isOpen, disabled) =>
  `group flex w-full items-center gap-3 rounded-xl border bg-white px-4 py-3 text-left transition-all duration-200 focus:outline-none ${
    isOpen
      ? "border-[#fdcc03] shadow-[0_0_0_3px_rgba(253,204,3,0.15)]"
      : "border-black/15 hover:border-black/30"
  } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`;

const dropdownIconClasses = (isOpen) =>
  `shrink-0 transition-colors duration-200 ${
    isOpen ? "text-black" : "text-black/60 group-hover:text-black"
  }`;

const dropdownArrowClasses = (isOpen) =>
  `flex shrink-0 items-center justify-center transition-all duration-200 ${
    isOpen ? "text-black" : "text-black/50 group-hover:text-black"
  }`;

// Same visual family as dropdownTriggerClasses (rounded-xl, px-4 py-3, gap-3),
// used for plain (non-toggle) fields like Date and Duration so every box in
// the Date / Start / End / Duration row matches height, radius, and spacing.
const staticFieldClasses =
  "flex w-full items-center gap-3 rounded-xl border border-black/15 bg-white px-4 py-3 shadow-sm transition-all duration-200 hover:border-black/30 focus-within:border-[#fdcc03] focus-within:shadow-[0_0_0_3px_rgba(253,204,3,0.15)]";

const dropdownPanelClasses =
  "absolute z-30 mt-2 w-full overflow-hidden rounded-xl border border-black/10 bg-white p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.12)] animate-[dropdownIn_0.15s_ease-out]";

const dropdownAllRowClasses =
  "mb-0.5 flex cursor-pointer items-center gap-3 rounded-lg border-b border-black/5 px-4 py-3 text-[15px] font-semibold text-[#800000] transition-all duration-150 hover:bg-[#fff8d6]";

const dropdownOptionRowClasses = (isSelected) =>
  `mb-0.5 flex cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-[15px] transition-all duration-150 last:mb-0 ${
    isSelected
      ? "bg-[#fdcc03]/15 font-semibold text-black"
      : "font-medium text-black hover:bg-[#fff8d6]"
  }`;

// SEARCHABLE SELECT FOR RANGE PICKER
function SearchableSelect({
  value,
  options,
  detailsMap,
  onChange,
  placeholder,
  useRegisterNo = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const wrapperRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getDisplayId = (no, d) => {
    if (!useRegisterNo) return no;
    const reg = String(d?.registerNo || "").trim();
    return reg ? reg : `No RegNo (${no})`;
  };

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    const lowerSearch = search.toLowerCase();
    return options.filter((no) => {
      const details = detailsMap.get(no);
      const searchString = details
        ? `${no} ${details.registerNo || ""} ${details.name || ""}`.toLowerCase()
        : no.toLowerCase();
      return searchString.includes(lowerSearch);
    });
  }, [options, detailsMap, search]);

  const details = value ? detailsMap.get(value) : null;
  const displayValue = value
    ? details
      ? `${getDisplayId(value, details)} - ${details.name}`
      : value
    : "";

  return (
    <div ref={wrapperRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center justify-between rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-left shadow-sm focus:border-[#800000] focus:outline-none hover:border-gray-400 transition"
        title={displayValue}
      >
        <span
          className={`truncate mr-2 ${value ? "text-black" : "text-gray-400"}`}
        >
          {displayValue || placeholder}
        </span>
        <ChevronDown size={14} className="text-gray-500 shrink-0" />
      </button>

      {isOpen && (
        <div className="absolute z-[60] left-0 mt-1 w-full min-w-[220px] rounded-md border border-gray-200 bg-white shadow-xl">
          <div className="p-2 border-b border-gray-100">
            <div className="relative">
              <Search
                size={12}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                autoFocus
                placeholder="Search..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded border border-gray-300 pl-6 pr-2 py-1 text-xs focus:border-[#800000] focus:outline-none"
              />
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto p-1">
            {filteredOptions.length === 0 ? (
              <div className="px-2 py-3 text-xs text-gray-500 text-center">
                No results
              </div>
            ) : (
              filteredOptions.map((no) => {
                const d = detailsMap.get(no);
                const label = d ? `${getDisplayId(no, d)} - ${d.name}` : no;
                return (
                  <button
                    key={no}
                    type="button"
                    onClick={() => {
                      onChange(no);
                      setIsOpen(false);
                      setSearch("");
                    }}
                    className={`w-full text-left px-2 py-1.5 text-xs rounded transition-colors ${value === no ? "bg-[#fdcc03]/30 font-semibold text-black" : "text-gray-700 hover:bg-gray-100"}`}
                  >
                    {label}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ANALOG CLOCK TIME PICKER
function polarPoint(index, radius, cx, cy) {
  const angle = ((index % 12) * 30 - 90) * (Math.PI / 180);
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  };
}

function to24Hour(hour, minute, period) {
  let h = parseInt(hour, 10) % 12;
  if (period === "PM") h += 12;

  return {
    h,
    m: parseInt(minute, 10),
  };
}

function toMinutesSinceMidnight(hour, minute, period) {
  const { h, m } = to24Hour(hour, minute, period);
  return h * 60 + m;
}

function AnalogClockPicker({
  label,
  IconComponent,
  hour,
  minute,
  period,
  onChange,
  selectedDate,
  minDateTime,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState("hour"); // "hour" | "minute"
  const wrapperRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
        setMode("hour");
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const displayValue =
    hour && minute !== "" ? `${hour}:${minute} ${period}` : "";

  const pad2 = (n) => String(n).padStart(2, "0");
  const isToday = (() => {
    if (!selectedDate) return false;

    const today = new Date();
    const todayString = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

    return selectedDate === todayString;
  })();

  const isTimePast = (h, m, p) => {
    if (!isToday || !minDateTime) return false;

    const selectedMinutes = toMinutesSinceMidnight(h, m, p);

    return selectedMinutes < minDateTime;
  };
  const handlePickHour = (h) => {
    onChange({ hour: pad2(h), minute, period });
    setMode("minute");
  };

  const handlePickMinute = (m) => {
    onChange({ hour, minute: pad2(m), period });
    setMode("hour");
    setIsOpen(false);
  };

  const cx = 90;
  const cy = 90;
  const outerRadius = 70;

  return (
    <div ref={wrapperRef} className="relative">
      <label className={labelClasses}>{label}</label>
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setIsOpen((prev) => !prev);
            setMode("hour");
          }}
          className={dropdownTriggerClasses(isOpen, false)}
        >
          {IconComponent && (
            <IconComponent
              size={18}
              strokeWidth={2}
              className={dropdownIconClasses(isOpen)}
            />
          )}
          <span
            className={`flex-1 min-w-0 truncate text-[14px] font-medium ${
              displayValue ? "text-black" : "text-black/45"
            }`}
          >
            {displayValue || "Select time"}
          </span>
          <span className={dropdownArrowClasses(isOpen)}>
            {isOpen ? (
              <ChevronUp size={18} strokeWidth={2} />
            ) : (
              <ChevronDown size={18} strokeWidth={2} />
            )}
          </span>
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-30 bottom-full mb-2 w-56 overflow-hidden rounded-xl border border-black/10 bg-white shadow-[0_10px_30px_rgba(0,0,0,0.12)] animate-[dropdownIn_0.15s_ease-out]">
          {/* Header: big time readout + AM/PM toggle */}
          <div className="flex items-center justify-between border-b border-gray-100 bg-[#FAFAFA] px-3 py-2">
            <div className="flex items-center gap-0.5 text-base font-bold text-[#000000]">
              <button
                type="button"
                onClick={() => setMode("hour")}
                className={
                  "rounded px-1 py-0.5 " +
                  (mode === "hour" ? "bg-[#FDCC03]/30 text-[#800000]" : "")
                }
              >
                {hour || "--"}
              </button>
              <span>:</span>
              <button
                type="button"
                onClick={() => setMode("minute")}
                className={
                  "rounded px-1 py-0.5 " +
                  (mode === "minute" ? "bg-[#FDCC03]/30 text-[#800000]" : "")
                }
              >
                {minute || "--"}
              </button>
            </div>
            <div className="flex overflow-hidden rounded-md border border-gray-300">
              {PERIOD_OPTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange({ hour, minute, period: p })}
                  className={
                    "px-1.5 py-0.5 text-[10px] font-semibold transition " +
                    (period === p
                      ? "bg-[#800000] text-white"
                      : "bg-white text-[#000000] hover:bg-gray-100")
                  }
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Analog clock face */}
          <div className="px-3 pb-3 pt-2">
            <svg viewBox="0 0 180 180" className="mx-auto block h-36 w-36">
              <circle cx={cx} cy={cy} r={outerRadius + 14} fill="#F4F5F7" />
              <circle
                cx={cx}
                cy={cy}
                r={outerRadius + 14}
                fill="none"
                stroke="#E5E7EB"
                strokeWidth="1"
              />
              <circle cx={cx} cy={cy} r="3" fill="#800000" />

              {mode === "hour"
                ? HOUR_VALUES.map((h) => {
                    const { x, y } = polarPoint(h, outerRadius, cx, cy);

                    const isSelected = hour === pad2(h);

                    // Check if this entire hour is already in the past
                    const hourIsPast =
                      isToday &&
                      PERIOD_OPTIONS.every((p) =>
                        MINUTE_VALUES.every((m) => isTimePast(h, m, p)),
                      );

                    return (
                      <g
                        key={h}
                        onClick={() => {
                          if (!hourIsPast) {
                            handlePickHour(h);
                          }
                        }}
                        className={
                          hourIsPast
                            ? "cursor-not-allowed opacity-30"
                            : "cursor-pointer"
                        }
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r="13"
                          fill={isSelected ? "#800000" : "transparent"}
                        />
                        <text
                          x={x}
                          y={y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="12"
                          fontWeight="600"
                          fill={isSelected ? "#FFFFFF" : "#000000"}
                        >
                          {h}
                        </text>
                      </g>
                    );
                  })
                : MINUTE_VALUES.map((m, idx) => {
                    const { x, y } = polarPoint(idx, outerRadius, cx, cy);
                    const isSelected = minute === pad2(m);
                    return (
                      <g
                        key={m}
                        onClick={() => handlePickMinute(m)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r="13"
                          fill={isSelected ? "#800000" : "transparent"}
                        />
                        <text
                          x={x}
                          y={y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="12"
                          fontWeight="600"
                          fill={isSelected ? "#FFFFFF" : "#000000"}
                        >
                          {pad2(m)}
                        </text>
                      </g>
                    );
                  })}
            </svg>

            <p className="mt-2 text-center text-[11px] text-[#9CA3AF]">
              {mode === "hour" ? "Select hour, then minute" : "Select minute"}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// SCHEDULE COMPONENT
export default function Schedule() {
  const pickerRef = useRef(null);
  const admissionPickerRef = useRef(null);
  const questionCodeRef = useRef(null);

  // ---------------- STATE ----------------
  const [category, setCategory] = useState("Normal");
  const [academicYear, setAcademicYear] = useState("");
  const [semester, setSemester] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [cie, setCie] = useState("");
  const [batch, setBatch] = useState("");
  // Holds the selected test's display label (questionCode); the matching
  // questionSetId is looked up from TEST_CODE_OPTIONS at submit time.
  const [questionCode, setquestionCode] = useState("");

  // Branch & Section (multi-select combo picker)
  const [selectedCombos, setSelectedCombos] = useState([]);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  // Admission Numbers (multi-select) — now shown for BOTH Normal and Retest
  const [selectedAdmissionNos, setSelectedAdmissionNos] = useState([]);
  const [isAdmissionPickerOpen, setIsAdmissionPickerOpen] = useState(false);
  const [admissionSearch, setAdmissionSearch] = useState("");
  const [showAllAdmissions, setShowAllAdmissions] = useState(false);

  // everything in between (inclusive), based on ADMISSION_NO_OPTIONS order.
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");

  const [date, setDate] = useState("");

  // 12-hour Start / End time
  const [startHour, setStartHour] = useState("");
  const [startMinute, setStartMinute] = useState("");
  const [startPeriod, setStartPeriod] = useState("AM");
  const [endHour, setEndHour] = useState("");
  const [endMinute, setEndMinute] = useState("");
  const [endPeriod, setEndPeriod] = useState("AM");
  const [duration, setDuration] = useState("");

  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // ---------------- REFERENCE DATA (batches, dept/section, tests, subjects)
  const [scheduleData, setScheduleData] = useState({
    batchDepartmentSections: [],
    tests: [],
    subjects: [],
  });
  const [isLoadingScheduleData, setIsLoadingScheduleData] = useState(true);
  const [scheduleDataError, setScheduleDataError] = useState("");
  const [questionCodeSpace, setQuestionCodeSpace] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const fetchScheduleData = async () => {
      setIsLoadingScheduleData(true);
      setScheduleDataError("");

      try {
        const body = await getScheduleFormData();

        if (body?.success === false) {
          throw new Error(
            body?.message || "Failed to load batches/departments/test codes.",
          );
        }

        if (!cancelled) {
          const currentAcademicYear = body?.data?.current_academic_year;

          setAcademicYear(currentAcademicYear || "");

          setScheduleData({
            batchDepartmentSections: body?.data?.batchDepartmentSections || [],

            tests: body?.data?.tests || [],

            subjects: body?.data?.subjects || [],

            academicYear: currentAcademicYear || "",
          });
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Schedule data fetch error:", error);

          setScheduleDataError(
            getApiErrorMessage(
              error,
              "Failed to load batches/departments/test codes.",
            ),
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingScheduleData(false);
        }
      }
    };

    fetchScheduleData();

    return () => {
      cancelled = true;
    };
  }, []);

  const BATCH_OPTIONS = useMemo(() => {
    if (!academicYear) return [];

    const startYear = academicYear.split("-")[0];

    const expectedBatch = `${startYear}-${Number(startYear) + 4}`;

    return [
      ...new Set(
        scheduleData.batchDepartmentSections
          .map((c) => c.batch)
          .filter((batch) => batch === expectedBatch),
      ),
    ].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  }, [scheduleData.batchDepartmentSections, academicYear]);

  useEffect(() => {
    if (batch && !BATCH_OPTIONS.includes(batch)) {
      setBatch("");
    }
  }, [academicYear, BATCH_OPTIONS, batch]);

  const isUniversityCategory = category === "University";

  const DEPT_SECTION_OPTIONS = useMemo(() => {
    const filtered = scheduleData.batchDepartmentSections.filter(
      (c) => !batch || c.batch === batch,
    );
    if (isUniversityCategory) {
      const deptMap = new Map();
      filtered.forEach((c) => {
        const dept = String(c.department || "").trim();
        if (dept && !deptMap.has(dept)) {
          deptMap.set(dept, {
            key: `${dept}__ALL`,
            dept,
            section: "ALL",
            label: dept,
          });
        }
      });
      return [...deptMap.values()].sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      );
    }
    return filtered
      .map((c) => ({
        key: `${c.department}__${c.section}`,
        dept: c.department,
        section: c.section,
        label: `${c.department} - Section ${c.section}`,
      }))
      .sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      );
  }, [scheduleData.batchDepartmentSections, batch, isUniversityCategory]);

  // Gets the exact ordered array of usernames directly out of the matched sections
  const ADMISSION_NO_OPTIONS = useMemo(() => {
    if (!batch) return [];

    const selectedOptions = scheduleData.batchDepartmentSections.filter(
      (item) =>
        String(item.batch || "").trim() === String(batch || "").trim() &&
        selectedCombos.some((comboKey) => {
          const [d, s] = comboKey.split("__");
          const deptMatch =
            String(item.department || "").trim().toLowerCase() ===
            String(d || "").trim().toLowerCase();
          if (isUniversityCategory || s === "ALL") {
            return deptMatch;
          }
          return (
            deptMatch &&
            String(item.section || "").trim().toUpperCase() ===
              String(s || "").trim().toUpperCase()
          );
        }),
    );

    if (isUniversityCategory) {
      const uniqueStudents = new Map();
      selectedOptions.forEach((item) => {
        (item.students || []).forEach((s) => {
          const id = typeof s === "object" ? s.username || s.admissionNo : s;
          if (id && !uniqueStudents.has(id)) {
            uniqueStudents.set(id, typeof s === "object" ? s : { admissionNo: id });
          }
        });
      });

      return [...uniqueStudents.entries()]
        .sort(([idA, stuA], [idB, stuB]) => {
          const regA = String(stuA?.registerNo || "").trim();
          const regB = String(stuB?.registerNo || "").trim();
          if (regA && !regB) return -1;
          if (!regA && regB) return 1;
          if (regA && regB) {
            return regA.localeCompare(regB, undefined, { numeric: true });
          }
          return String(idA).localeCompare(String(idB), undefined, {
            numeric: true,
          });
        })
        .map(([id]) => id);
    }

    const admissionNumbers = selectedOptions.flatMap((item) =>
      (item.students || []).map((s) =>
        typeof s === "object" ? (s.username || s.admissionNo) : s,
      ),
    );

    return [...new Set(admissionNumbers.filter(Boolean))];
  }, [
    scheduleData.batchDepartmentSections,
    batch,
    selectedCombos,
    isUniversityCategory,
  ]);

  // Lookup map to quickly get name, registerNo, and gender based on a username
  const ADMISSION_DETAILS = useMemo(() => {
    const map = new Map();
    scheduleData.batchDepartmentSections.forEach((item) => {
      (item.students || []).forEach((s) => {
        if (typeof s === "object" && s !== null) {
          const id = s.username || s.admissionNo;
          if (id) {
            map.set(id, s);
          }
        }
      });
    });
    return map;
  }, [scheduleData.batchDepartmentSections]);

  // Filter admission options based on search text (searches number, registerNo, and name)
  const filteredAdmissionOptions = useMemo(() => {
    if (!admissionSearch.trim()) return ADMISSION_NO_OPTIONS;

    const lowerSearch = admissionSearch.toLowerCase();
    return ADMISSION_NO_OPTIONS.filter((no) => {
      const details = ADMISSION_DETAILS.get(no);
      const searchString = details
        ? `${no} ${details.registerNo || ""} ${details.name || ""}`.toLowerCase()
        : no.toLowerCase();
      return searchString.includes(lowerSearch);
    });
  }, [ADMISSION_NO_OPTIONS, ADMISSION_DETAILS, admissionSearch]);

  const TEST_CODE_OPTIONS = useMemo(
    () =>
      [...scheduleData.tests].sort((a, b) =>
        String(a.questionCode || "").localeCompare(
          String(b.questionCode || ""),
          undefined,
          { numeric: true },
        ),
      ),
    [scheduleData.tests],
  );
  const TEST_CODE_LABELS = useMemo(
    () => TEST_CODE_OPTIONS.map((t) => t.questionCode),
    [TEST_CODE_OPTIONS],
  );

  const selectedTest = useMemo(
    () => TEST_CODE_OPTIONS.find((t) => t.questionCode === questionCode),
    [TEST_CODE_OPTIONS, questionCode],
  );

  const selectedTestAudioDuration = useMemo(() => {
    if (!selectedTest || selectedTest.type === "comprehension") return null;
    const dur = Number(selectedTest.audioDurationMinutes ?? selectedTest.duration ?? 0);
    return dur > 0 ? dur : null;
  }, [selectedTest]);

  const handleQuestionCodeChange = (newCode) => {
    setquestionCode(newCode);
    if (!newCode) return;
    const test = TEST_CODE_OPTIONS.find((t) => t.questionCode === newCode);
    if (test) {
      if (test.type === "comprehension") {
        setDuration((prev) => prev || "30");
      } else {
        const qDuration = Number(test.audioDurationMinutes ?? test.duration ?? 0);
        const autoDuration = Math.ceil(qDuration * 2) + 5;
        setDuration(String(autoDuration));
      }
    }
  };

  const draftsRef = useRef({ Normal: null, Retest: null, University: null });

  const session = getAdminSession();
  const isAdmin = session?.user?.role === "admin" || session?.role === "admin";
  const categoryOptions = useMemo(() => {
    return isAdmin ? ["Normal", "Retest", "University"] : ["Normal", "Retest"];
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin && category === "University") {
      setCategory("Normal");
    }
  }, [isAdmin, category]);

  const SUBJECT_OPTIONS = useMemo(() => {
    const list =
      Array.isArray(scheduleData.subjects) &&
      scheduleData.subjects.length > 0
        ? scheduleData.subjects.map((s) => s.subjectName)
        : [
            "COMMUNICATIVE ENGLISH LABORATORY",
            "TECHNICAL ENGLISH LABORATORY",
          ];
    return [...list].sort((a, b) => String(a).localeCompare(String(b)));
  }, [scheduleData.subjects]);

  const captureCurrentFields = () => ({
    subjectName,
    semester,
    cie,
    batch,
    questionCode,
    selectedCombos,
    selectedAdmissionNos,
    rangeFrom,
    rangeTo,
    date,
    startHour,
    startMinute,
    startPeriod,
    endHour,
    endMinute,
    endPeriod,
    duration,
  });

  // Applies a saved draft (or blanks everything if none was saved yet)
  const applyFields = (draft) => {
    const d = draft || {};
    // NOTE: academicYear is intentionally NOT part of the per-category
    // draft. It is a single global value fetched once from the server
    // (see scheduleData.academicYear / the fetchScheduleData effect) and
    // must stay in sync across Normal / Retest / University. Resetting it
    // here on every category switch was emptying it for any category that
    // didn't have a saved draft yet, which in turn emptied BATCH_OPTIONS
    // and disabled the Batch dropdown for Retest/University.
    setSubjectName(d.subjectName || "");
    setSemester(d.semester || "");
    setCie(d.cie || "");
    setBatch(d.batch || "");
    setquestionCode(d.questionCode || "");
    setSelectedCombos(d.selectedCombos || []);
    setIsPickerOpen(false);
    setSelectedAdmissionNos(d.selectedAdmissionNos || []);
    setIsAdmissionPickerOpen(false);
    setRangeFrom(d.rangeFrom || "");
    setRangeTo(d.rangeTo || "");
    setDate(d.date || "");
    setStartHour(d.startHour || "");
    setStartMinute(d.startMinute || "");
    setStartPeriod(d.startPeriod || "AM");
    setEndHour(d.endHour || "");
    setEndMinute(d.endMinute || "");
    setEndPeriod(d.endPeriod || "AM");
    if (d.duration) {
      setDuration(d.duration);
    } else if (d.questionCode) {
      const test = scheduleData.tests?.find(
        (t) => t.questionCode === d.questionCode,
      );
      if (test) {
        if (test.type === "comprehension") {
          setDuration((prev) => prev || "30");
        } else {
          const qDuration = Number(test.audioDurationMinutes ?? test.duration ?? 0);
          setDuration(String(Math.ceil(qDuration * 2) + 5));
        }
      } else {
        setDuration("");
      }
    } else {
      setDuration("");
    }
    setAdmissionSearch("");
  };

  const resetFormFields = () => {
    applyFields(null);
    draftsRef.current[category] = null;
  };

  // ThemeDropdown hands back the picked value directly (not an event).
  const handleCategoryChange = (nextCategory) => {
    if (!nextCategory || nextCategory === category) return;
    if (nextCategory === "University" && !isAdmin) {
      toast.error("University examination is restricted to administrators only.");
      return;
    }
    // Save whatever is currently on screen under the category we're leaving
    draftsRef.current[category] = captureCurrentFields();
    // Restore whatever was previously saved for the category we're entering
    applyFields(draftsRef.current[nextCategory]);
    setCategory(nextCategory);
  };

  useEffect(() => {
    setSelectedCombos((prev) => {
      const validKeys = new Set(DEPT_SECTION_OPTIONS.map((o) => o.key));
      const next = prev.filter((k) => validKeys.has(k));
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch]);

  // Close dropdowns when clicking outside them
  useEffect(() => {
    function handleClickOutside(event) {
      if (pickerRef.current && !pickerRef.current.contains(event.target)) {
        setIsPickerOpen(false);
      }
      if (
        admissionPickerRef.current &&
        !admissionPickerRef.current.contains(event.target)
      ) {
        setIsAdmissionPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  // Question Code dropdown - control main page extra space
  useEffect(() => {
    const handleQuestionCodeClick = (event) => {
      if (!questionCodeRef.current) return;

      if (questionCodeRef.current.contains(event.target)) {
        setQuestionCodeSpace(true);
      } else {
        setQuestionCodeSpace(false);
      }
    };

    document.addEventListener("mousedown", handleQuestionCodeClick);

    return () => {
      document.removeEventListener("mousedown", handleQuestionCodeClick);
    };
  }, []);

  // Auto-clear the confirmation banner
  useEffect(() => {
    if (!statusMessage) return;
    const timer = setTimeout(() => setStatusMessage(""), 4000);
    return () => clearTimeout(timer);
  }, [statusMessage]);

  // Auto-clear the validation error banner
  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(""), 6000);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  // ---------------- DEPARTMENT & SECTION FUNCTIONS ----------------
  const isAllCombosSelected =
    DEPT_SECTION_OPTIONS.length > 0 &&
    selectedCombos.length === DEPT_SECTION_OPTIONS.length;

  const handleComboToggle = (key) => {
    setSelectedCombos((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleToggleAllCombos = () => {
    setSelectedCombos(
      isAllCombosSelected ? [] : DEPT_SECTION_OPTIONS.map((o) => o.key),
    );
  };

  const handleRemoveCombo = (key) => {
    setSelectedCombos((prev) => prev.filter((k) => k !== key));
  };

  const handleClearAllCombos = () => setSelectedCombos([]);

  const getComboLabel = (key) =>
    DEPT_SECTION_OPTIONS.find((o) => o.key === key)?.label || key;

  // ---------------- ADMISSION NUMBER FUNCTIONS ----------------
  const isAllAdmissionSelected =
    ADMISSION_NO_OPTIONS.length > 0 &&
    selectedAdmissionNos.length === ADMISSION_NO_OPTIONS.length;

  const handleAdmissionToggle = (no) => {
    setSelectedAdmissionNos((prev) =>
      prev.includes(no) ? prev.filter((n) => n !== no) : [...prev, no],
    );
  };

  const handleToggleAllAdmission = () => {
    setSelectedAdmissionNos(
      isAllAdmissionSelected ? [] : [...ADMISSION_NO_OPTIONS],
    );
  };

  const handleRemoveAdmission = (no) => {
    setSelectedAdmissionNos((prev) => prev.filter((n) => n !== no));
  };

  // Clears everything, and doubles as "undo" for the whole selection
  const handleClearAllAdmission = () => setSelectedAdmissionNos([]);

  const handleApplyAdmissionRange = () => {
    if (!rangeFrom || !rangeTo) return;

    const fromIndex = ADMISSION_NO_OPTIONS.indexOf(rangeFrom);
    const toIndex = ADMISSION_NO_OPTIONS.indexOf(rangeTo);
    if (fromIndex === -1 || toIndex === -1) return;

    const start = Math.min(fromIndex, toIndex);
    const end = Math.max(fromIndex, toIndex);
    const rangeNos = ADMISSION_NO_OPTIONS.slice(start, end + 1);

    setSelectedAdmissionNos((prev) => {
      const merged = new Set(prev);
      rangeNos.forEach((no) => merged.add(no));
      return ADMISSION_NO_OPTIONS.filter((no) => merged.has(no));
    });
  };

  // Converts 12-hour hour/minute/period into 24-hour {h, m}.
  const to24Hour = (hour, minute, period) => {
    let h = parseInt(hour, 10) % 12;
    if (period === "PM") h += 12;
    return { h, m: parseInt(minute, 10) };
  };

  const buildIsoDateTime = (dateStr, hour, minute, period) => {
    if (!dateStr || !hour || !minute) return null;
    const { h, m } = to24Hour(hour, minute, period);
    const pad2 = (n) => String(n).padStart(2, "0");
    return `${dateStr}T${pad2(h)}:${pad2(m)}:00`;
  };

  const toMinutesSinceMidnight = (hour, minute, period) => {
    const { h, m } = to24Hour(hour, minute, period);
    return h * 60 + m;
  };

  const validateForm = () => {
    const problems = [];

    if (!academicYear) problems.push("Academic Year is required");
    if (!semester) problems.push("Semester is required");
    if ((category === "Normal" || category === "Retest") && !cie)
      problems.push("CIE (I, II, or III) is required");
    if (!batch) problems.push("Batch is required");
    if (!questionCode) problems.push("Test Code is required");
    if (!date) problems.push("Date is required");
    if (date) {
      const today = new Date();

      const todayString = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      if (date < todayString) {
        problems.push("Date cannot be in the past");
      }
    }

    const durationNumber = Number(duration);
    if (!duration.trim()) {
      problems.push("Duration is required");
    } else if (!Number.isInteger(durationNumber) || durationNumber <= 0) {
      problems.push("Duration must be a positive whole number of minutes");
    }

    if (selectedCombos.length === 0)
      problems.push("Select at least one Branch & Section");

    if (category !== "Normal") {
      const hasStartTime = startHour && startMinute && startPeriod;
      const hasEndTime = endHour && endMinute && endPeriod;
      if (!hasStartTime) problems.push("Start Time is required");
      if (!hasEndTime) problems.push("End Time is required");

      // Start time cannot be in the past when scheduling for today
      if (date && hasStartTime) {
        const now = new Date();

        const todayString = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

        if (date === todayString) {
          const currentMinutes = now.getHours() * 60 + now.getMinutes();

          const startMinutes = toMinutesSinceMidnight(
            startHour,
            startMinute,
            startPeriod,
          );

          if (startMinutes <= currentMinutes) {
            problems.push("Start Time must be later than the current time");
          }
        }
      }

      if (hasStartTime) {
        const startMinutes = toMinutesSinceMidnight(
          startHour,
          startMinute,
          startPeriod,
        );
        if (startMinutes < 510) {
          problems.push("Start Time cannot be earlier than 8:30 AM IST");
        } else if (startMinutes > 1020) {
          problems.push("Start Time cannot be later than 5:00 PM IST");
        }
      }

      if (hasEndTime) {
        const endMinutes = toMinutesSinceMidnight(
          endHour,
          endMinute,
          endPeriod,
        );
        if (endMinutes > 1020) {
          problems.push("End Time cannot be later than 5:00 PM IST");
        } else if (endMinutes < 510) {
          problems.push("End Time cannot be earlier than 8:30 AM IST");
        }
      }

      if (hasStartTime && hasEndTime) {
        const startMinutes = toMinutesSinceMidnight(
          startHour,
          startMinute,
          startPeriod,
        );
        const endMinutes = toMinutesSinceMidnight(endHour, endMinute, endPeriod);

        if (endMinutes <= startMinutes) {
          problems.push("End Time must be after Start Time");
        } else if (duration.trim()) {
          const windowMinutes = endMinutes - startMinutes;

          if (
            Number.isInteger(durationNumber) &&
            durationNumber > windowMinutes
          ) {
            problems.push(
              "Duration cannot be greater than the Start Time to End Time window",
            );
          }
        }
      }

      if (category === "Retest" && selectedAdmissionNos.length === 0) {
        problems.push("Select at least one Admission Number for Retest");
      }
      if (category === "University" && selectedAdmissionNos.length === 0) {
        problems.push("Select at least one Admission Number for University");
      }
    }

    return problems;
  };

  // ---------------- SUBMIT ----------------
  const handleSubmit = async (e) => {
    e.preventDefault();

    const problems = validateForm();
    if (problems.length > 0) {
      setStatusMessage("");
      setErrorMessage(problems.join(" • "));
      return;
    }

    if (category === "University" && !isAdmin) {
      setStatusMessage("");
      setErrorMessage("University examinations can only be scheduled by administrators.");
      return;
    }

    const selectedTest = TEST_CODE_OPTIONS.find(
      (t) => t.questionCode === questionCode,
    );
    const questionSetId = selectedTest?.questionSetId;

    if (!questionSetId) {
      setStatusMessage("");
      setErrorMessage("Test Code is required");
      return;
    }

    const durationMinutes = Number(duration);

    setIsSubmitting(true);
    setErrorMessage("");
    setStatusMessage("");

    const startTime =
      category === "Normal"
        ? null
        : buildIsoDateTime(date, startHour, startMinute, startPeriod);
    const endTime =
      category === "Normal"
        ? null
        : buildIsoDateTime(date, endHour, endMinute, endPeriod);

    const combosToSubmit = selectedCombos
      .map((key) => DEPT_SECTION_OPTIONS.find((o) => o.key === key))
      .filter(Boolean);

    const results = await Promise.allSettled(
      combosToSubmit.map((combo) => {
        // If multiple combos are selected, filter admission numbers to this department/section
        const comboStudents = scheduleData.batchDepartmentSections
          .filter((item) => {
            const batchMatch =
              String(item.batch || "").trim() === String(batch || "").trim();
            const deptMatch =
              String(item.department || "").trim().toLowerCase() ===
              String(combo.dept || "").trim().toLowerCase();
            if (isUniversityCategory || combo.section === "ALL") {
              return batchMatch && deptMatch;
            }
            return (
              batchMatch &&
              deptMatch &&
              String(item.section || "").trim().toUpperCase() ===
                String(combo.section || "").trim().toUpperCase()
            );
          })
          .flatMap((item) =>
            (item.students || []).map((s) =>
              typeof s === "object" ? (s.username || s.admissionNo) : s,
            ),
          );
        const comboAdmissionSet = new Set(comboStudents);
        const admissionsForCombo =
          selectedCombos.length > 1
            ? selectedAdmissionNos.filter((no) => comboAdmissionSet.has(no))
            : selectedAdmissionNos;

        const chosenSubject = (scheduleData.subjects || []).find(
          (s) => s.subjectName === subjectName,
        );
        const fallbackSubject = getSubjectDetails(semester);
        const finalSubjectName =
          chosenSubject?.subjectName || subjectName || fallbackSubject.name;
        const finalSubjectCode =
          chosenSubject?.subjectCode || fallbackSubject.code;

        const isUnivRetest = category === "Retest" && cie === "University";
        const payload = {
          category: category.toLowerCase(),
          cie: isUnivRetest ? undefined : (cie || undefined),
          ...(isUnivRetest ? { retestFor: "university" } : {}),
          questionSetId,
          subjectName: finalSubjectName,
          subjectCode: finalSubjectCode,
          department: combo.dept,
          batch,
          academicYear,
          semester: semester.toLowerCase(),
          section: combo.section,
          admissionNo:
            category === "Normal"
              ? []
              : admissionsForCombo.length > 0
                ? admissionsForCombo
                : selectedAdmissionNos,
          duration: durationMinutes,
          date,
          startTime,
          endTime,
        };

        return scheduleExam(payload).then((body) => {
          if (body?.success === false) {
            throw new Error(
              `${combo.label}: ${
                body?.message || body?.error || "Request failed"
              }`,
            );
          }

          return body;
        });
      }),
    );

    setIsSubmitting(false);

    const failures = results.filter((r) => r.status === "rejected");
    const successCount = results.length - failures.length;

    if (failures.length === 0) {
      const verb =
        category === "Retest"
          ? "Retest assigned"
          : category === "University"
            ? "University exam scheduled"
            : "Exam scheduled";
      const unitLabel = isUniversityCategory ? "department" : "section";
      toast.success(
        `${verb} for ${successCount} ${unitLabel}${successCount > 1 ? "s" : ""}.`,
      );
      resetFormFields();
    } else {
      if (successCount > 0) {
        const unitLabel = isUniversityCategory ? "department" : "section";
        toast.success(
          `${successCount} ${unitLabel}${successCount > 1 ? "s" : ""} scheduled successfully.`,
        );
      }
      setErrorMessage(
        failures
          .map((f) => {
            // 1. Prioritize the backend error message if it exists
            const backendMessage = f.reason?.response?.data?.message;
            if (backendMessage) {
              return backendMessage;
            }

            // 2. Fallback to status-based messages
            if (f.reason?.response?.status === 409) {
              return "Invalid schedule details. Please check and try again.";
            }

            // 3. Ultimate fallback
            return "Unable to create the schedule. Please try again.";
          })
          .join(" • "),
      );
    }
  };

  // ---------------- RENDER ----------------
  return (
    <div
      className={`relative min-h-screen w-full bg-white px-4 pt-10 md:px-10 ${
        questionCodeSpace ? "pb-96" : "pb-10"
      }`}
    >
      {" "}
      <div className="relative mx-auto max-w-3xl">
        {/* ---------------- HEADER (SAME FOR BOTH CATEGORIES) ---------------- */}
        <div className="mb-8 flex items-center gap-4">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#FDCC03]/40 bg-[#800000] shadow-md shadow-[#800000]/20">
            <ClipboardClock
              className="h-7 w-7 text-[#FDCC03]"
              strokeWidth={2}
            />
          </div>
          <div>
            <h3
              className="text-2xl font-bold tracking-tight md:text-3xl"
              style={{ color: colors.accent }}
            >
              Schedule Examination
            </h3>
            <p className="mt-1 text-sm text-[#808080]">
              Create and manage examination schedules for students.
            </p>
          </div>
        </div>

        {/* ---------------- SINGLE UNIFIED FORM ---------------- */}
        <form onSubmit={handleSubmit}>
          {/* Category */}
          <div className={"mb-6 " + cardClasses}>
            <label className={labelClasses}>Category</label>
            <ThemeDropdown
              icon={BadgeCheck}
              value={category}
              options={categoryOptions}
              onChange={handleCategoryChange}
              placeholder="Select Category"
            />
          </div>

          <div className={cardClasses + " md:p-6"}>
            <h2
              className="mb-5 text-center text-lg font-bold"
              style={{ color: colors.accent }}
            >
              Schedule Details
            </h2>

            <div className="flex flex-col gap-5">
              {/* Academic Year & Semester */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClasses}>Academic Year</label>
                  <div className="relative">
                    <CalendarRange className={iconLeftClasses} />

                    <input
                      type="text"
                      value={scheduleData.academicYear || ""}
                      readOnly
                      placeholder="Academic Year"
                      className={boxClasses}
                      style={{
                        pointerEvents: "none",
                        cursor: "default",
                        opacity: 0.6,
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClasses}>Semester</label>
                  <ThemeDropdown
                    icon={Layers}
                    value={semester}
                    options={SEMESTER_OPTIONS}
                    onChange={setSemester}
                    placeholder="Select Semester"
                  />
                </div>
              </div>

              {/* Subject Name */}
              <div>
                <label className={labelClasses}>Subject Name</label>
                <ThemeDropdown
                  icon={BookOpen}
                  value={subjectName}
                  options={SUBJECT_OPTIONS}
                  onChange={setSubjectName}
                  placeholder="Select Subject Name"
                />
              </div>

              {/* Batch */}
              <div>
                <label className={labelClasses}>Batch</label>
                <ThemeDropdown
                  icon={GraduationCap}
                  value={batch}
                  options={BATCH_OPTIONS}
                  onChange={setBatch}
                  placeholder={
                    academicYear ? "Select Batch" : "Select Academic Year first"
                  }
                  loading={isLoadingScheduleData}
                  disabled={!academicYear}
                />
              </div>

              {/* CIE (Normal and Retest) */}
              {(category === "Normal" || category === "Retest") && (
                <div>
                  <label className={labelClasses}>
                    {category === "Retest" ? "Exam / CIE" : "CIE"}{" "}
                    {category === "Retest" && (
                      <span className="text-xs text-gray-500 font-normal">
                        (CIE or University this retest belongs to)
                      </span>
                    )}
                  </label>
                  <ThemeDropdown
                    icon={BadgeCheck}
                    value={cie}
                    options={category === "Retest" ? RETEST_CIE_OPTIONS : CIE_OPTIONS}
                    onChange={setCie}
                    placeholder={category === "Retest" ? "Select CIE or University" : "Select CIE"}
                  />
                </div>
              )}

              {/* Branch & Section */}
              <div ref={pickerRef} className="relative">
                <label className={labelClasses}>Branch &amp; Section</label>
                <button
                  type="button"
                  disabled={isLoadingScheduleData}
                  onClick={() => setIsPickerOpen((prev) => !prev)}
                  className={dropdownTriggerClasses(
                    isPickerOpen,
                    isLoadingScheduleData,
                  )}
                >
                  <Building2
                    size={18}
                    strokeWidth={2}
                    className={dropdownIconClasses(isPickerOpen)}
                  />
                  <span
                    className={`flex-1 truncate text-[15px] font-medium ${
                      selectedCombos.length ? "text-black" : "text-black/45"
                    }`}
                  >
                    {selectedCombos.length
                      ? `${selectedCombos.length} Selected`
                      : isUniversityCategory
                        ? "Select branch"
                        : "Select branch & section"}
                  </span>
                  <span className={dropdownArrowClasses(isPickerOpen)}>
                    {isPickerOpen ? (
                      <ChevronUp size={18} strokeWidth={2} />
                    ) : (
                      <ChevronDown size={18} strokeWidth={2} />
                    )}
                  </span>
                </button>

                {isPickerOpen && (
                  <div className={dropdownPanelClasses}>
                    <label className={dropdownAllRowClasses}>
                      <input
                        type="checkbox"
                        checked={isAllCombosSelected}
                        onChange={handleToggleAllCombos}
                        className="h-4 w-4 rounded border-gray-300 accent-[#800000]"
                      />
                      All
                    </label>
                    <div className="max-h-60 overflow-y-auto">
                      {DEPT_SECTION_OPTIONS.map((option) => (
                        <label
                          key={option.key}
                          className={dropdownOptionRowClasses(
                            selectedCombos.includes(option.key),
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={selectedCombos.includes(option.key)}
                            onChange={() => handleComboToggle(option.key)}
                            className="h-4 w-4 rounded border-gray-300 accent-[#800000]"
                          />
                          {option.label}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {selectedCombos.length > 0 && (
                  <div className="mt-3 rounded-lg border border-gray-200 bg-white p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#000000]">
                        Selected ({selectedCombos.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleClearAllCombos}
                        className="flex items-center gap-1 text-xs font-semibold text-[#800000] hover:underline"
                      >
                        <Undo2 className="h-3 w-3" />
                        Clear All
                      </button>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {selectedCombos.map((key) => (
                        <div
                          key={key}
                          className="flex items-center justify-between rounded-md bg-white px-3 py-1.5 text-xs text-[#000000] shadow-sm"
                        >
                          <span className="flex items-center gap-2">
                            <Users className="h-3.5 w-3.5 text-[#800000]" />
                            {getComboLabel(key)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveCombo(key)}
                            className="rounded-full p-0.5 text-[#9CA3AF] transition hover:bg-[#800000]/10 hover:text-[#800000]"
                            aria-label={`Remove ${getComboLabel(key)}`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Admission Number (for Retest and University) */}
              {(category === "Retest" || category === "University") && (
                <div ref={admissionPickerRef} className="relative">
                  <label className={labelClasses}>
                    {isUniversityCategory ? "Register Number" : "Admission Number"}
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsAdmissionPickerOpen((prev) => !prev)}
                    className={dropdownTriggerClasses(
                      isAdmissionPickerOpen,
                      false,
                    )}
                  >
                    <BadgeCheck
                      size={18}
                      strokeWidth={2}
                      className={dropdownIconClasses(isAdmissionPickerOpen)}
                    />
                    <span
                      className={`flex-1 truncate text-[15px] font-medium ${
                        selectedAdmissionNos.length
                          ? "text-black"
                          : "text-black/45"
                      }`}
                    >
                      {selectedAdmissionNos.length
                        ? `${selectedAdmissionNos.length} Selected`
                        : isUniversityCategory
                          ? "Select register number(s)"
                          : "Select admission number(s)"}
                    </span>
                    <span className={dropdownArrowClasses(isAdmissionPickerOpen)}>
                      {isAdmissionPickerOpen ? (
                        <ChevronUp size={18} strokeWidth={2} />
                      ) : (
                        <ChevronDown size={18} strokeWidth={2} />
                      )}
                    </span>
                  </button>

                  {isAdmissionPickerOpen && (
                    <div className={dropdownPanelClasses + " p-0"}>
                      {/* Range picker: select from-number to-number */}
                      <div className="border-b border-black/5 bg-[#FAFAFA] p-3">
                        <p className="mb-2 text-xs font-semibold text-[#000000]">
                          Select Range
                        </p>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <SearchableSelect
                              value={rangeFrom}
                              options={ADMISSION_NO_OPTIONS}
                              detailsMap={ADMISSION_DETAILS}
                              onChange={setRangeFrom}
                              placeholder="From"
                              useRegisterNo={isUniversityCategory}
                            />
                          </div>
                          <span className="shrink-0 text-xs font-semibold text-[#9CA3AF]">
                            to
                          </span>
                          <div className="flex-1 min-w-0">
                            <SearchableSelect
                              value={rangeTo}
                              options={ADMISSION_NO_OPTIONS}
                              detailsMap={ADMISSION_DETAILS}
                              onChange={setRangeTo}
                              placeholder="To"
                              useRegisterNo={isUniversityCategory}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleApplyAdmissionRange}
                          disabled={!rangeFrom || !rangeTo}
                          className="mt-2 w-full rounded-md bg-[#800000] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#690000] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Add Range
                        </button>
                      </div>

                      {/* Search Bar for Main Checkbox List */}
                      <div className="p-2 border-b border-black/5 bg-white sticky top-0 z-10">
                        <div className="relative">
                          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                          <input
                            type="text"
                            placeholder="Search by name or number..."
                            value={admissionSearch}
                            onChange={(e) => setAdmissionSearch(e.target.value)}
                            className="w-full pl-8 pr-8 py-1.5 text-sm border border-gray-300 rounded-md focus:outline-none focus:border-[#800000] focus:ring-1 focus:ring-[#800000]"
                          />
                          {admissionSearch && (
                            <button
                              type="button"
                              onClick={() => setAdmissionSearch("")}
                              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="max-h-56 overflow-y-auto p-1.5 relative">
                        {!admissionSearch && (
                          <label className={dropdownAllRowClasses}>
                            <input
                              type="checkbox"
                              checked={isAllAdmissionSelected}
                              onChange={handleToggleAllAdmission}
                              className="h-4 w-4 rounded border-gray-300 accent-[#800000]"
                            />
                            All
                          </label>
                        )}

                        {filteredAdmissionOptions.length === 0 ? (
                          <div className="p-4 text-center text-sm text-gray-500">
                            No students found matching "{admissionSearch}"
                          </div>
                        ) : (
                          filteredAdmissionOptions.map((no) => {
                            const details = ADMISSION_DETAILS.get(no);
                            const displayId = isUniversityCategory
                              ? String(details?.registerNo || "").trim() ||
                                `No RegNo (${no})`
                              : no;
                            const label = details
                              ? `${displayId} - ${details.name} (${details.gender})`
                              : displayId;

                            return (
                              <label
                                key={no}
                                className={dropdownOptionRowClasses(
                                  selectedAdmissionNos.includes(no),
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedAdmissionNos.includes(no)}
                                  onChange={() => handleAdmissionToggle(no)}
                                  className="h-4 w-4 rounded border-gray-300 accent-[#800000]"
                                />
                                {label}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {selectedAdmissionNos.length > 0 && (
                    <div className="mt-3 rounded-lg border border-gray-200 bg-white p-3">
                      {/* Header */}
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#000000]">
                          Selected ({selectedAdmissionNos.length})
                        </span>

                        <button
                          type="button"
                          onClick={handleClearAllAdmission}
                          className="flex items-center gap-1 text-xs font-semibold text-[#800000] hover:underline"
                        >
                          <Undo2 className="h-3 w-3" />
                          Clear All
                        </button>
                      </div>

                      {/* First 4 selected students */}
                      <div className="flex flex-col gap-1.5">
                        {(showAllAdmissions
                          ? selectedAdmissionNos
                          : selectedAdmissionNos.slice(0, 4)
                        ).map((no) => {
                          const details = ADMISSION_DETAILS.get(no);
                          const displayId = isUniversityCategory
                            ? String(details?.registerNo || "").trim() ||
                              `No RegNo (${no})`
                            : no;
                          const label = details
                            ? `${displayId} - ${details.name}`
                            : displayId;

                          return (
                            <div
                              key={no}
                              className="flex items-center justify-between rounded-md bg-white px-3 py-1.5 text-xs text-[#000000] shadow-sm"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#800000]" />

                                <span className="truncate">{label}</span>
                              </span>

                              <button
                                type="button"
                                onClick={() => handleRemoveAdmission(no)}
                                className="rounded-full p-0.5 text-[#9CA3AF] transition hover:bg-[#800000]/10 hover:text-[#800000]"
                                aria-label={`Remove ${no}`}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      {/* View More */}
                      {selectedAdmissionNos.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setShowAllAdmissions((prev) => !prev)}
                          className="mt-2 w-full text-center text-xs font-semibold text-[#800000] hover:underline"
                        >
                          {showAllAdmissions
                            ? "View Less"
                            : `View More (${selectedAdmissionNos.length - 4} more)`}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Question Code / Date / Start Time / End Time / Duration */}
              <style>
                {`
    /* Force the empty dd-mm-yyyy segments to render at full text contrast
       instead of the browser's faint placeholder tone. */
    .date-input-dark {
      color-scheme: light;
    }
    .date-input-dark::-webkit-datetime-edit-text,
    .date-input-dark::-webkit-datetime-edit-month-field,
    .date-input-dark::-webkit-datetime-edit-day-field,
    .date-input-dark::-webkit-datetime-edit-year-field {
      color: #1F2937;
    }
    .date-input-dark::-webkit-calendar-picker-indicator {
      margin-left: auto;
      opacity: 0.6;
    }
    /* Hide native number spinner so it never crowds the "mins" suffix. */
    .no-spinner::-webkit-outer-spin-button,
    .no-spinner::-webkit-inner-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    .no-spinner {
      -moz-appearance: textfield;
    }
  `}
              </style>

              {/* Question Code (2 boxes wide) + Date (1 box wide, matches the row below) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div
                  ref={questionCodeRef}
                  className="relative sm:col-span-2 min-w-0"
                >
                  <label className={labelClasses}>Question Code</label>
                  <ThemeDropdown
                    icon={BookOpenCheck}
                    value={questionCode}
                    options={TEST_CODE_LABELS}
                    onChange={handleQuestionCodeChange}
                    placeholder="Select Test Code"
                    loading={isLoadingScheduleData}
                  />
                  {selectedTest && (
                    <div className="mt-2 flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                          selectedTest.type === "comprehension"
                            ? "bg-amber-100 text-amber-900 border border-amber-300"
                            : "bg-blue-100 text-blue-900 border border-blue-300"
                        }`}
                      >
                        {selectedTest.type === "comprehension"
                          ? "📖 Reading Comprehension"
                          : "🎧 Audio Listening"}
                      </span>
                      {selectedTest.type === "comprehension" ? (
                        <span className="text-xs text-gray-500">
                          Passage reading test
                        </span>
                      ) : (
                        selectedTestAudioDuration && (
                          <span className="text-xs text-gray-500">
                            Audio: {selectedTestAudioDuration}m
                          </span>
                        )
                      )}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <label className={labelClasses}>Date</label>
                  <div className={staticFieldClasses}>
                    <CalendarDays
                      size={18}
                      strokeWidth={2}
                      className="shrink-0 text-black/60"
                    />
                    <input
                      type="date"
                      value={date}
                      min={(() => {
                        const today = new Date();

                        return `${today.getFullYear()}-${String(
                          today.getMonth() + 1,
                        ).padStart(
                          2,
                          "0",
                        )}-${String(today.getDate()).padStart(2, "0")}`;
                      })()}
                      onChange={(e) => setDate(e.target.value)}
                      className="date-input-dark w-full flex-1 bg-transparent text-[14px] font-medium text-black outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Start Time / End Time / Duration */}
              {category === "Normal" ? (
                <div>
                  <label className={labelClasses}>
                    Duration
                    {selectedTestAudioDuration !== null && (
                      <span className="ml-2 text-xs font-normal text-black/55">
                        (2 × {selectedTestAudioDuration}m + 5m = {Math.ceil(selectedTestAudioDuration * 2) + 5}m)
                      </span>
                    )}
                  </label>
                  <div className={staticFieldClasses}>
                    <Clock3
                      size={18}
                      strokeWidth={2}
                      className="shrink-0 text-black/60"
                    />
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      placeholder="Duration in minutes"
                      className="no-spinner w-full flex-1 bg-transparent text-[14px] font-medium text-black outline-none placeholder:text-black/45"
                    />
                    <span className="shrink-0 text-xs font-semibold text-[#808080]">
                      mins
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="min-w-0">
                    <AnalogClockPicker
                      label="Start Time"
                      IconComponent={Clock3}
                      hour={startHour}
                      minute={startMinute}
                      period={startPeriod}
                      selectedDate={date}
                      minDateTime={(() => {
                        const now = new Date();
                        return now.getHours() * 60 + now.getMinutes();
                      })()}
                      onChange={({ hour, minute, period }) => {
                        setStartHour(hour);
                        setStartMinute(minute);
                        setStartPeriod(period);
                      }}
                    />
                  </div>

                  <div className="min-w-0">
                    <AnalogClockPicker
                      label="End Time"
                      IconComponent={Clock4}
                      hour={endHour}
                      minute={endMinute}
                      period={endPeriod}
                      onChange={({ hour, minute, period }) => {
                        setEndHour(hour);
                        setEndMinute(minute);
                        setEndPeriod(period);
                      }}
                    />
                  </div>

                  <div className="min-w-0">
                    <label className={labelClasses}>
                      Duration
                      {selectedTestAudioDuration !== null && (
                        <span className="ml-2 text-xs font-normal text-black/55">
                          (2 × {selectedTestAudioDuration}m + 5m = {Math.ceil(selectedTestAudioDuration * 2) + 5}m)
                        </span>
                      )}
                    </label>
                    <div className={staticFieldClasses}>
                      <Clock3
                        size={18}
                        strokeWidth={2}
                        className="shrink-0 text-black/60"
                      />
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={duration}
                        onChange={(e) => setDuration(e.target.value)}
                        placeholder=""
                        className="no-spinner w-full flex-1 bg-transparent text-[14px] font-medium text-black outline-none placeholder:text-black/45"
                      />
                      <span className="shrink-0 text-xs font-semibold text-[#808080]">
                        mins
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isSubmitting || isLoadingScheduleData}
              className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-[#FDCC03] px-6 py-3.5 text-sm font-bold text-[#000000] transition-colors duration-200 hover:bg-[#800000] hover:text-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
              {isSubmitting
                ? "Submitting..."
                : isLoadingScheduleData
                  ? "Loading options..."
                  : category === "Retest"
                    ? "Assign Retest"
                    : category === "University"
                      ? "Schedule University Exam"
                      : "Schedule Exam"}
            </button>

            {scheduleDataError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Couldn't load batches/departments/test codes:{" "}
                  {scheduleDataError}
                </span>
              </div>
            )}

            {errorMessage && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {statusMessage && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#800000]/20 bg-[#800000]/3 px-4 py-3 text-sm font-medium text-[#800000]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {statusMessage}
              </div>
            )}
          </div>
        </form>
      </div>
      <ToastContainer
        position="bottom-right"
        autoClose={3000}
        hideProgressBar={false}
        closeOnClick
        pauseOnHover
        draggable
      />
    </div>
  );
}

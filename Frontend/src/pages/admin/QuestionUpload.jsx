import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  FileText,
  Headphones,
  FileSpreadsheet,
  Upload,
  Send,
  Info,
  AlertTriangle,
  Download,
  Trash2,
  BookOpen,
} from "lucide-react";
import { toast, ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import {
  uploadQuestions,
  getQuestionFormData,
  deleteQuestionSet,
} from "../../services/adminService";
import { getApiErrorMessage } from "../../utils/apiError";

// 👇 Update this import path to point to where you saved your ThemeDropdown component
import ThemeDropdown from "../../components/common/ThemeDropDown";

/* ============================================================
   Question Upload card

   No fixed viewport height / internal scroll on purpose - if its
   content is taller than the screen, the page itself scrolls,
   not this card.
   ============================================================ */
function QuestionUploadCard() {
  const [showInstructions, setShowInstructions] = useState(false);
  const [showMp3Popup, setShowMp3Popup] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [examType, setExamType] = useState("audio"); // "audio" | "comprehension"
  const [questionCode, setQuestionCode] = useState("");
  const [passage, setPassage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [audioFile, setAudioFile] = useState(null);
  const [questionFile, setQuestionFile] = useState(null);

  const testInstructions = [
    {
      id: 1,
      text: (
        <>
          Select the <b>Examination Type</b>: Audio Listening or Paragraph Comprehension.
        </>
      ),
    },
    {
      id: 2,
      text: (
        <>
          Enter a clear and meaningful <b>Question Code</b> for the English test.
        </>
      ),
    },
    {
      id: 3,
      text: (
        <>
          {examType === "audio" ? (
            <>Upload the <b>audio file in MP3 format only</b>.</>
          ) : (
            <>Enter or paste the <b>Reading Comprehension Passage / Paragraph</b>.</>
          )}
        </>
      ),
    },
    {
      id: 4,
      text: (
        <>
          Upload the questions file in the required <b>Excel (.xlsx) format</b>.
          Please reference and use the <b>template.xlsx</b> file to ensure
          correct formatting.
        </>
      ),
    },
    {
      id: 5,
      text: (
        <>
          Check all question details and uploaded files before clicking{" "}
          <b>Upload Question</b>.
        </>
      ),
    },
  ];

  const handleAudioChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const isMp3 =
      file.name.toLowerCase().endsWith(".mp3") && file.type === "audio/mpeg";

    if (!isMp3) {
      setShowMp3Popup(true);
      e.target.value = "";
      setAudioFile(null);
      return;
    }

    setAudioFile(file);
  };

  const handleTemplateDownload = () => {
    const link = document.createElement("a");
    link.href = `${import.meta.env.VITE_BASE_URL}/templates/QUESTION_BANK_TEMPLATE.xlsx`;
    link.download = "QUESTION_BANK_TEMPLATE.xlsx";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSubmit = async () => {
    if (!questionCode.trim()) {
      toast.error("Please enter a Question Code.");
      return;
    }

    if (examType === "audio" && !audioFile) {
      toast.error("Please upload an MP3 audio file.");
      return;
    }

    if (examType === "comprehension" && !passage.trim()) {
      toast.error("Please enter the reading comprehension passage.");
      return;
    }

    if (!questionFile) {
      toast.error("Please upload the questions Excel file.");
      return;
    }

    if (isSubmitting) return;

    setIsSubmitting(true);
    setUploadError(null);

    try {
      const data = await uploadQuestions({
        questionCode,
        type: examType,
        audioFile: examType === "audio" ? audioFile : null,
        passage: examType === "comprehension" ? passage : null,
        questionFile,
      });

      if (!data.success) {
        throw new Error(
          getApiErrorMessage(data, "Failed to upload questions.")
        );
      }

      toast.success(
        `${examType === "comprehension" ? "Paragraph Comprehension" : "Audio"} Question uploaded successfully.`
      );

      setQuestionCode("");
      setPassage("");
      setAudioFile(null);
      setQuestionFile(null);
      setUploadError(null);

      const audioInput = document.getElementById("audio-upload");
      if (audioInput) audioInput.value = "";
      const excelInput = document.getElementById("excel-upload");
      if (excelInput) excelInput.value = "";
    } catch (error) {
      console.error("Upload Question Error:", error);
      const errMsg = getApiErrorMessage(
        error,
        "Something went wrong while uploading questions.",
      );
      setUploadError(errMsg);
      toast.error(errMsg, { autoClose: 6000 });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-[650px] mx-auto bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.08)] flex flex-col">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 sm:p-8 pb-5 border-b border-gray-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#800000]/10 flex items-center justify-center shrink-0">
            <Upload size={20} className="text-[#800000]" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#800000]">
            Question Upload
          </h1>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleTemplateDownload}
            className="flex items-center gap-2 border border-gray-300 bg-white text-gray-700 hover:bg-[#800000] hover:text-white hover:border-[#800000] px-4 py-2 rounded-lg text-sm font-semibold transition-colors shadow-sm"
            title="Download Template"
          >
            <Download size={16} />
            <span className="hidden sm:inline">Template</span>
          </button>
          <button
            type="button"
            onClick={() => setShowInstructions(true)}
            className="w-9 h-9 rounded-full border border-gray-300 bg-white text-gray-700 hover:bg-[#800000] hover:text-white hover:border-[#800000] flex items-center justify-center font-bold transition-colors shadow-sm shrink-0"
            title="Instructions"
          >
            !
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="p-6 sm:p-8 space-y-6">
        {/* Exam Type Selector */}
        <div>
          <label className="block text-sm font-bold text-[#800000] mb-2">
            Examination Type
          </label>
          <div className="grid grid-cols-2 gap-3 p-1.5 bg-gray-100 rounded-xl">
            <button
              type="button"
              onClick={() => setExamType("audio")}
              className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-semibold text-sm transition-all ${
                examType === "audio"
                  ? "bg-[#800000] text-white shadow-sm"
                  : "text-gray-700 hover:text-black"
              }`}
            >
              <Headphones size={18} />
              Audio Listening
            </button>
            <button
              type="button"
              onClick={() => setExamType("comprehension")}
              className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-semibold text-sm transition-all ${
                examType === "comprehension"
                  ? "bg-[#800000] text-white shadow-sm"
                  : "text-gray-700 hover:text-black"
              }`}
            >
              <BookOpen size={18} />
              Paragraph Comprehension
            </button>
          </div>
        </div>

        {/* Question Code */}
        <div>
          <label className="flex items-center gap-2 text-sm font-bold text-[#800000] mb-2">
            <FileText size={16} />
            Question Code
          </label>
          <input
            type="text"
            placeholder="Enter question code (e.g. COMP-01 or AUD-01)"
            value={questionCode}
            onChange={(e) => setQuestionCode(e.target.value)}
            className="w-full border border-gray-300 rounded-xl px-4 py-3 outline-none focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 transition-all placeholder:text-gray-400"
          />
        </div>

        {/* Audio Upload Dropzone (Audio only) */}
        {examType === "audio" && (
          <div>
            <label className="flex items-center gap-2 text-sm font-bold text-[#800000] mb-2">
              <Headphones size={16} />
              Audio File
            </label>
            <input
              type="file"
              id="audio-upload"
              className="hidden"
              accept=".mp3"
              onChange={handleAudioChange}
            />
            <label
              htmlFor="audio-upload"
              className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-[#D4AF37] rounded-xl cursor-pointer bg-gray-50/50 hover:bg-[#FFF9E8] transition-colors"
            >
              <Upload size={24} className="text-[#D4AF37] mb-2" />
              <p className="font-semibold text-gray-700 text-center px-4 line-clamp-1 break-all">
                {audioFile ? audioFile.name : "Click to upload Audio"}
              </p>
              <span className="text-sm text-gray-500 mt-1">MP3 only</span>
            </label>
          </div>
        )}

        {/* Paragraph / Passage Input (Comprehension only) */}
        {examType === "comprehension" && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="flex items-center gap-2 text-sm font-bold text-[#800000]">
                <BookOpen size={16} />
                Reading Passage / Paragraph
              </label>
              <span className="text-xs text-gray-500 font-medium">
                {passage.trim()
                  ? `${passage.trim().split(/\s+/).length} words`
                  : "0 words"}
              </span>
            </div>
            <textarea
              rows={7}
              placeholder="Paste or type the full reading comprehension passage/paragraphs here..."
              value={passage}
              onChange={(e) => setPassage(e.target.value)}
              className="w-full border border-gray-300 rounded-xl px-4 py-3 outline-none focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/20 transition-all placeholder:text-gray-400 text-sm leading-relaxed"
            />
            <div className="mt-2 flex items-center justify-between text-xs text-gray-500">
              <span>Students will read this passage during the examination.</span>
              <label className="cursor-pointer text-[#800000] hover:underline font-semibold">
                Import from text file
                <input
                  type="file"
                  accept=".txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (event) => setPassage(event.target.result);
                      reader.readAsText(file);
                    }
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {/* Excel Upload Dropzone */}
        <div>
          <label className="flex items-center gap-2 text-sm font-bold text-[#800000] mb-2">
            <FileSpreadsheet size={16} />
            Questions (Excel)
          </label>
          <input
            type="file"
            id="excel-upload"
            className="hidden"
            accept=".xlsx,.xls"
            onChange={(e) => setQuestionFile(e.target.files[0])}
          />
          <label
            htmlFor="excel-upload"
            className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-[#D4AF37] rounded-xl cursor-pointer bg-gray-50/50 hover:bg-[#FFF9E8] transition-colors"
          >
            <Upload size={24} className="text-[#D4AF37] mb-2" />
            <p className="font-semibold text-gray-700 text-center px-4 line-clamp-1 break-all">
              {questionFile ? questionFile.name : "Click to upload Questions"}
            </p>
            <span className="text-sm text-gray-500 mt-1">Excel (.xlsx)</span>
          </label>
        </div>
      </div>

      {/* Footer */}
      <div className="p-6 sm:p-8 pt-5 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center text-sm text-gray-500 bg-gray-50 px-3 py-2 rounded-lg w-full sm:w-auto">
          <Info size={16} className="text-[#D4AF37] mr-2 shrink-0" />
          <span className="line-clamp-1">
            Ensure files match the template format.
          </span>
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSubmitting}
          className={`w-full sm:w-auto min-w-[180px] h-[46px] flex items-center justify-center gap-2 rounded-xl font-semibold shadow-md transition-all ${
            isSubmitting
              ? "bg-gray-300 text-gray-500 cursor-not-allowed"
              : "bg-[#FDCC03] hover:bg-[#800000] hover:text-white text-gray-900 cursor-pointer"
          }`}
        >
          {isSubmitting ? (
            <>
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
              <span>Processing...</span>
            </>
          ) : (
            <>
              <Send size={18} />
              <span>Upload Question</span>
            </>
          )}
        </button>
      </div>

      {/* Upload Error Popup */}
      {uploadError &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[2147483000] p-4"
            style={{ isolation: "isolate" }}
            onClick={() => setUploadError(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 w-full max-w-[480px] text-center transform transition-all border border-red-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} className="text-red-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">
                Question Upload Failed
              </h2>
              <p className="text-xs uppercase tracking-wider font-semibold text-red-600 mb-3">
                Reason for failure
              </p>
              <div className="bg-red-50/70 border border-red-200/80 rounded-xl p-4 mb-6 text-left">
                <p className="text-sm text-gray-800 leading-relaxed font-medium break-words">
                  {uploadError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="w-full bg-[#800000] hover:bg-[#5e0000] text-white font-semibold py-3 rounded-xl transition-colors shadow-sm"
              >
                Understood
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* MP3 Popup */}
      {showMp3Popup &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[2147483000] p-4"
            style={{ isolation: "isolate" }}
          >
            <div className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 w-full max-w-[400px] text-center transform transition-all">
              <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} className="text-amber-500" />
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">
                Invalid Audio File
              </h2>
              <p className="text-gray-600 mb-6">
                Only MP3 files are allowed for audio uploads.
              </p>
              <button
                onClick={() => setShowMp3Popup(false)}
                className="w-full bg-[#800000] hover:bg-[#5e0000] text-white font-semibold py-3 rounded-xl transition-colors"
              >
                Understood
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Instructions Popup */}
      {showInstructions &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[2147483000]"
            style={{ isolation: "isolate" }}
            onClick={() => setShowInstructions(false)}
          >
            <div
              className="bg-white w-full max-w-[600px] max-h-[85vh] rounded-2xl shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-4 px-6 py-5 border-b shrink-0">
                <div className="w-10 h-10 rounded-full bg-[#800000] text-white flex items-center justify-center text-lg font-bold shrink-0 shadow-sm">
                  !
                </div>
                <h2 className="text-xl font-bold text-gray-900">
                  Instructions to Upload Question
                </h2>
              </div>

              <div className="px-6 py-6 overflow-y-auto">
                <p className="text-gray-600 mb-6">
                  Please follow the instructions below before uploading the
                  question:
                </p>

                <ol className="space-y-5 text-gray-700 text-sm sm:text-base">
                  {testInstructions.map((item) => (
                    <li key={item.id} className="flex gap-4">
                      <span className="font-bold text-[#D4AF37] text-lg shrink-0">
                        {item.id}.
                      </span>
                      <span className="pt-0.5">{item.text}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="px-6 py-5 border-t bg-gray-50 flex justify-end shrink-0 rounded-b-2xl">
                <button
                  onClick={() => setShowInstructions(false)}
                  className="bg-[#800000] hover:bg-[#5e0000] text-white px-8 py-2.5 rounded-xl font-semibold transition-colors shadow-sm"
                >
                  Got It
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/* ============================================================
   Delete Question card (Using ThemeDropdown)
   ============================================================ */
function DeleteQuestionCard() {
  const [questionCode, setQuestionCode] = useState("");
  const [questionsList, setQuestionsList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Fetch available questions when the component mounts
  useEffect(() => {
    const fetchQuestions = async () => {
      setIsLoading(true);
      try {
        const formData = await getQuestionFormData();
        if (formData.success) {
          setQuestionsList(formData?.data?.tests || []);
        } else {
          toast.error("Failed to load questions list.");
        }
      } catch (error) {
        console.error("Fetch Questions Error:", error);
        toast.error(
          getApiErrorMessage(error, "Could not fetch available questions."),
        );
      } finally {
        setIsLoading(false);
      }
    };

    fetchQuestions();
  }, []);

  const handleDeleteClick = () => {
    if (!questionCode.trim()) {
      toast.error("Please select a Question Code.");
      return;
    }
    setShowConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (isDeleting) return;
    setIsDeleting(true);

    try {
      const questionSet = questionsList.find(
        (item) => item.questionCode === questionCode,
      );

      if (!questionSet || !questionSet.questionSetId) {
        throw new Error("Question ID was not found for this code.");
      }

      const deleteData = await deleteQuestionSet(questionSet.questionSetId);

      if (!deleteData.success) {
        throw new Error(deleteData.message || "Failed to delete question.");
      }

      toast.success("Question deleted successfully.");

      setQuestionCode("");
      setShowConfirm(false);
      setQuestionsList((prev) =>
        prev.filter((item) => item.questionCode !== questionCode),
      );
    } catch (error) {
      console.error("Delete Question Error:", error);
      toast.error(
        getApiErrorMessage(
          error,
          "Something went wrong while deleting the question.",
        ),
      );
    } finally {
      setIsDeleting(false);
    }
  };

  // Extract array of strings for the custom ThemeDropdown component
  const questionOptions = questionsList
    .map((q) => q.questionCode)
    .sort((a, b) =>
      String(a || "").localeCompare(String(b || ""), undefined, {
        numeric: true,
      }),
    );

  return (
    <div className="w-full max-w-[650px] mx-auto bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.08)] flex flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 p-6 sm:p-8 pb-5 border-b border-gray-100">
        <div className="w-10 h-10 rounded-full bg-[#800000]/10 flex items-center justify-center shrink-0">
          <Trash2 size={20} className="text-[#800000]" />
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-[#800000]">
          Delete Question
        </h1>
      </div>

      {/* Content */}
      <div className="p-6 sm:p-8 space-y-6">
        <div>
          <label className="flex items-center gap-2 text-sm font-bold text-[#800000] mb-2">
            <FileText size={16} />
            Select Question Code
          </label>

          {/* Using custom ThemeDropdown */}
          <ThemeDropdown
            icon={FileText}
            value={questionCode}
            options={questionOptions}
            onChange={(val) => setQuestionCode(val)}
            placeholder="-- Select a Question Code --"
            loading={isLoading}
            disabled={isLoading}
          />
        </div>
      </div>

      {/* Footer */}
      <div className="p-6 sm:p-8 pt-5 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center text-sm text-gray-500 bg-gray-50 px-3 py-2 rounded-lg w-full sm:w-auto">
          <Info size={16} className="text-[#D4AF37] mr-2 shrink-0" />
          <span className="line-clamp-1">This action cannot be undone.</span>
        </div>

        <button
          type="button"
          onClick={handleDeleteClick}
          disabled={isDeleting || !questionCode}
          className={`w-full sm:w-auto min-w-[180px] h-[46px] flex items-center justify-center gap-2 rounded-xl font-semibold shadow-md transition-all ${
            isDeleting || !questionCode
              ? "bg-gray-300 text-gray-500 cursor-not-allowed"
              : "bg-[#800000] hover:bg-[#5e0000] text-white cursor-pointer"
          }`}
        >
          {isDeleting ? (
            <>
              <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
              <span>Deleting...</span>
            </>
          ) : (
            <>
              <Trash2 size={18} />
              <span>Delete Question</span>
            </>
          )}
        </button>
      </div>

      {/* Confirm Delete Popup */}
      {showConfirm &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[2147483000] p-4"
            style={{ isolation: "isolate" }}
          >
            <div className="bg-white rounded-2xl shadow-2xl p-6 sm:p-8 w-full max-w-[400px] text-center transform transition-all">
              <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={32} className="text-red-500" />
              </div>
              <h2 className="text-xl font-bold text-gray-900 mb-2">
                Delete this question?
              </h2>
              <p className="text-gray-600 mb-6">
                Question code{" "}
                <span className="font-semibold text-gray-900">
                  {questionCode.trim()}
                </span>{" "}
                and its uploaded files will be permanently removed. This cannot
                be undone.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowConfirm(false)}
                  disabled={isDeleting}
                  className="flex-1 border border-gray-300 text-gray-700 hover:bg-gray-50 font-semibold py-3 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="flex-1 bg-[#800000] hover:bg-[#5e0000] text-white font-semibold py-3 rounded-xl transition-colors disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isDeleting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
                      <span>Deleting...</span>
                    </>
                  ) : (
                    "Delete"
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/* ============================================================
   Question Upload Management landing page (default export)
   ============================================================ */
export default function QuestionUploadManagement() {
  const [activeTab, setActiveTab] = useState("upload");

  const tabs = [
    { key: "upload", label: "Upload Question", icon: Upload },
    { key: "delete", label: "Delete Question", icon: Trash2 },
  ];

  return (
    <div className="w-full py-10 px-4 sm:px-6 lg:px-8 bg-gray-50/50">
      {/* Header */}
      <div className="flex flex-col items-center text-center mb-8">
        <div className="w-[70px] h-[70px] rounded-full bg-[#800000] flex items-center justify-center mb-4 shadow-md">
          <Upload size={30} className="text-[#FDCC03]" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#800000] mb-2">
          Question Upload Management
        </h1>
        <p className="text-gray-500 max-w-md">
          Upload new questions or delete previously uploaded questions
        </p>
      </div>

      {/* Segmented Tab Control */}
      <div className="flex justify-center mb-8">
        <div className="inline-flex items-center gap-2 bg-[#FBF3DC] rounded-2xl p-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm sm:text-base font-semibold transition-colors ${
                  isActive
                    ? "bg-[#800000] text-white shadow-sm"
                    : "text-gray-600 hover:text-gray-800"
                }`}
              >
                <Icon size={16} className={isActive ? "text-[#FDCC03]" : ""} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Section */}
      {activeTab === "upload" ? <QuestionUploadCard /> : <DeleteQuestionCard />}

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

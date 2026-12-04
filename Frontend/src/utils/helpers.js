// =====================================================
// Shuffle Functions (Fisher-Yates)
// =====================================================

export function shuffleQuestions(array) {
    if (!Array.isArray(array)) return [];
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

export function shuffleOptions(question) {
    const options = Array.isArray(question.options)
        ? [...question.options]
        : [];

    for (let i = options.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [options[i], options[j]] = [options[j], options[i]];
    }

    const reindexedOptions = options.map((opt, idx) => ({
        ...opt,
        key: String.fromCharCode(65 + idx),
    }));

    return {
        ...question,
        options: reindexedOptions,
    };
}


// =====================================================
// Audio Helpers
// =====================================================

export function remainingPlays(
    playCount,
    maxPlays = 2
) {
    return Math.max(maxPlays - playCount, 0);
}


export function isAudioLocked(
    playCount,
    maxPlays = 2
) {
    return playCount >= maxPlays;
}


// =====================================================
// Question Helpers
// =====================================================

export function answeredCount(answers) {
    return Object.keys(answers).length;
}


export function isAllQuestionsAnswered(
    answers,
    questions
) {
    return (
        answeredCount(answers) === questions.length
    );
}


// =====================================================
// Countdown Helpers
// =====================================================

export function getProgress(
    countdown,
    total = 7
) {
    if (total <= 0) return 0;

    return (countdown / total) * 100;
}


// =====================================================
// Violation Helpers
// =====================================================


// =====================================================
// Test State Helpers
// =====================================================
export function saveTestState(state, admissionNo, testId) {
    const key = `audioTestState:${admissionNo}:${testId}`;

    sessionStorage.setItem(
        key,
        JSON.stringify(state)
    );
}

export function getTestState(admissionNo, testId) {
    const key = `audioTestState:${admissionNo}:${testId}`;

    const saved = sessionStorage.getItem(key);

    return saved ? JSON.parse(saved) : null;
}

export function clearTestState(admissionNo, testId) {
    const key = `audioTestState:${admissionNo}:${testId}`;

    sessionStorage.removeItem(key);
}

// =====================================================
// Time Helpers
// =====================================================

export function formatTime(seconds) {

    if (!Number.isFinite(seconds)) {
        return "00:00";
    }

    const mins = Math.floor(seconds / 60);

    const secs = Math.floor(seconds % 60);

    return `${mins}:${secs
        .toString()
        .padStart(2, "0")}`;
}

// =====================================================
// Student Session Helpers
// =====================================================

export function saveStudentSession(session) {
    sessionStorage.setItem(
        "studentSession",
        JSON.stringify(session)
    );

    window.dispatchEvent(
        new Event("studentSessionChanged")
    );
}

export function getStudentSession() {
    const saved = sessionStorage.getItem(
        "studentSession"
    );

    return saved
        ? JSON.parse(saved)
        : null;
}

export function clearStudentSession() {
    Object.keys(sessionStorage)
        .filter((key) => key.startsWith("sentResults:"))
        .forEach((key) => sessionStorage.removeItem(key));
    sessionStorage.removeItem(
        "studentSession"
    );

    window.dispatchEvent(
        new Event("studentSessionChanged")
    );
}

export function saveAdminSession(session) {
    sessionStorage.setItem(
        "adminSession",
        JSON.stringify(session)
    );

    window.dispatchEvent(
        new Event("adminSessionChanged")
    );
}

export function  getAdminSession() {
    const saved = sessionStorage.getItem(
        "adminSession"
    );

    return saved
        ? JSON.parse(saved)
        : null;
}

export function clearAdminSession() {
    sessionStorage.removeItem(
        "adminSession"
    );

    window.dispatchEvent(
        new Event("adminSessionChanged")
    );
}
// =====================================================
// Sent Result Tracking Helpers
// (per admissionNo — "already sent" persists across
// refresh but resets on logout/login)
// =====================================================

export function getSentResults(admissionNo) {
    if (!admissionNo) return [];

    const saved = sessionStorage.getItem(
        `sentResults:${admissionNo}`
    );

    return saved ? JSON.parse(saved) : [];
}

export function markResultSent(admissionNo, testId) {
    if (!admissionNo || !testId) return;

    const current = getSentResults(admissionNo);

    if (!current.includes(testId)) {
        sessionStorage.setItem(
            `sentResults:${admissionNo}`,
            JSON.stringify([...current, testId])
        );
    }
}

// =====================================================
// Subject Information Helpers
// =====================================================
export function getSubjectDetails(semester) {
    const semStr = String(semester || "").trim().toLowerCase();

    // Semester 1 / Odd
    if (
        semStr === "odd" ||
        semStr === "1" ||
        semStr === "sem1" ||
        semStr === "sem 1" ||
        semStr === "semester 1" ||
        semStr === "semester1" ||
        semStr === "i"
    ) {
        return {
            code: "23EN102L",
            name: "COMMUNICATIVE ENGLISH LABORATORY",
            semester: "Sem 1",
            semesterTitle: "Semester 1",
        };
    }

    // Semester 2 / Even (default)
    return {
        code: "23EN104L",
        name: "TECHNICAL ENGLISH LABORATORY",
        semester: "Sem 2",
        semesterTitle: "Semester 2",
    };
}

// =====================================================
// Exam Timing Helpers
// =====================================================
export function formatEndTimeIST(endTime) {
    if (!endTime) return null;
    const d = new Date(endTime);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    });
}

export function getServerOffsetMs(examData) {
    if (!examData?.serverTime) return 0;
    const serverMs = new Date(examData.serverTime).getTime();
    return Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
}

export function isPastExamHoursIST(serverOffsetMs = 0) {
    const istDate = new Date(
        new Date(Date.now() + serverOffsetMs).toLocaleString("en-US", {
            timeZone: "Asia/Kolkata",
        })
    );
    const istMinutes = istDate.getHours() * 60 + istDate.getMinutes();
    return istMinutes >= 1020 || istMinutes < 510;
}

export function resolveExamEndTimestamp(examData, savedState) {
    const now = Date.now();
    const serverOffsetMs = getServerOffsetMs(examData);

    let initialSeconds;
    if (
        !examData?.resumed &&
        savedState?.endTimestamp != null &&
        Number.isFinite(Number(savedState.endTimestamp))
    ) {
        return Number(savedState.endTimestamp);
    } else if (
        !examData?.resumed &&
        savedState?.timeRemaining != null &&
        Number(savedState.timeRemaining) > 0
    ) {
        initialSeconds = Number(savedState.timeRemaining);
    } else if (examData?.timeRemaining != null && Number(examData.timeRemaining) >= 0) {
        initialSeconds = Number(examData.timeRemaining);
    } else {
        initialSeconds = Number(examData?.duration || 0) * 60;
    }

    let endTimestamp = now + initialSeconds * 1000;

    if (examData?.endTime) {
        const scheduleEndMs = new Date(examData.endTime).getTime();
        if (Number.isFinite(scheduleEndMs)) {
            const clientAlignedScheduleEnd = scheduleEndMs - serverOffsetMs;
            endTimestamp = Math.min(endTimestamp, clientAlignedScheduleEnd);
        }
    }

    return endTimestamp;
}

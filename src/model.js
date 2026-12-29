const STAFF = [
  { id: "dashboard", icon: "dashboard", label: "dashboard", group: "overview", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "students", icon: "students", label: "students", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "lecturers", icon: "lecturers", label: "lecturers", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "faculties", icon: "faculties", label: "faculties", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "departments", icon: "departments", label: "departments", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "years", icon: "years", label: "years", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "semesters", icon: "semesters", label: "semesters", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "courses", icon: "courses", label: "courses", group: "academic", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "offerings", icon: "offerings", label: "offerings", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "enrollments", icon: "enrollments", label: "enrollments", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "classrooms", icon: "classrooms", label: "classrooms", group: "academic", roles: ["superadmin", "registrar"] },
  { id: "timetable", icon: "timetable", label: "timetable", group: "academic", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "results", icon: "results", label: "results", group: "academic", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "announcements", icon: "announcements", label: "announcements", group: "campus", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "notifications", icon: "notifications", label: "notifications", group: "campus", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "users", icon: "users", label: "users", group: "system", roles: ["superadmin"] },
  { id: "roles", icon: "roles", label: "roles", group: "system", roles: ["superadmin"] },
  { id: "logs", icon: "logs", label: "logs", group: "system", roles: ["superadmin"] },
  { id: "settings", icon: "settings", label: "settings", group: "account", roles: ["superadmin", "registrar", "lecturer"] },
  { id: "about", icon: "about", label: "about", group: "account", roles: ["superadmin", "registrar", "lecturer"] }
];

const STUDENT = [
  { id: "dashboard", icon: "dashboard", label: "dashboard", group: "student" },
  { id: "profile", icon: "profile", label: "profile", group: "student" },
  { id: "courses", icon: "courses", label: "myCourses", group: "student" },
  { id: "timetable", icon: "timetable", label: "myTimetable", group: "student" },
  { id: "results", icon: "results", label: "myResults", group: "student" },
  { id: "announcements", icon: "announcements", label: "announcements", group: "student" },
  { id: "notifications", icon: "notifications", label: "notifications", group: "student" },
  { id: "settings", icon: "settings", label: "settings", group: "student" }
];

export function navFor(role) {
  if (role === "student") return STUDENT;
  return STAFF.filter((item) => item.roles.includes(role));
}

export function roleLabel(role, t) {
  if (role === "lecturer") return t("lecturerRole");
  return t(role);
}

const STATUS_OPTIONS = ["registered", "inProgress", "completed", "deferred", "withdrawn"];
const OPEN_OPTIONS = ["open", "closed", "draft"];
const ACTIVE_OPTIONS = ["active", "inactive"];

export const RESOURCES = {
  students: {
    collection: "students",
    blurb: "studentsBlurb",
    create: "students",
    columns: [
      { key: "id", label: "studentId", kind: "mono" },
      { key: "name", label: "name" },
      { key: "faculty", label: "faculty" },
      { key: "department", label: "department" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["id", "name", "faculty", "department", "email"],
    filters: [
      { key: "status", label: "status", options: STATUS_OPTIONS },
      { key: "faculty", label: "faculty", from: "faculties" }
    ]
  },
  lecturers: {
    collection: "lecturers",
    blurb: "lecturersBlurb",
    create: "lecturers",
    columns: [
      { key: "name", label: "name" },
      { key: "faculty", label: "faculty" },
      { key: "department", label: "department" },
      { key: "email", label: "email" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "faculty", "department", "email"],
    filters: [{ key: "faculty", label: "faculty", from: "faculties" }, { key: "status", label: "status", options: ACTIVE_OPTIONS }]
  },
  faculties: {
    collection: "faculties",
    blurb: "facultiesBlurb",
    create: "faculties",
    columns: [
      { key: "name", label: "faculty" },
      { key: "dean", label: "dean" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "dean"],
    filters: [{ key: "status", label: "status", options: ACTIVE_OPTIONS }]
  },
  departments: {
    collection: "departments",
    blurb: "departmentsBlurb",
    create: "departments",
    columns: [
      { key: "name", label: "department" },
      { key: "faculty", label: "faculty" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "faculty"],
    filters: [{ key: "faculty", label: "faculty", from: "faculties" }]
  },
  years: {
    collection: "years",
    blurb: "yearsBlurb",
    create: "years",
    columns: [
      { key: "label", label: "year" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["label"],
    filters: [{ key: "status", label: "status", options: ["active", "closed"] }]
  },
  semesters: {
    collection: "semesters",
    blurb: "semestersBlurb",
    create: "semesters",
    columns: [
      { key: "name", label: "semester" },
      { key: "year", label: "year" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "year"],
    filters: [{ key: "status", label: "status", options: ["registered", "inProgress", "completed"] }]
  },
  courses: {
    collection: "courses",
    blurb: "coursesBlurb",
    create: "courses",
    columns: [
      { key: "code", label: "code", kind: "mono" },
      { key: "name", label: "course", i18n: true },
      { key: "faculty", label: "faculty" },
      { key: "credits", label: "credits" },
      { key: "category", label: "category", kind: "category" }
    ],
    search: ["code", "name", "nameSo", "faculty", "lecturer"],
    filters: [
      { key: "category", label: "category", options: ["core", "elective", "lab"] },
      { key: "faculty", label: "faculty", from: "faculties" }
    ]
  },
  offerings: {
    collection: "offerings",
    blurb: "offeringsBlurb",
    create: "offerings",
    columns: [
      { key: "course", label: "course", kind: "mono" },
      { key: "lecturer", label: "lecturer" },
      { key: "section", label: "section" },
      { key: "seats", label: "seats" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["course", "lecturer", "semester", "section"],
    filters: [{ key: "status", label: "status", options: OPEN_OPTIONS }]
  },
  enrollments: {
    collection: "enrollments",
    blurb: "enrollmentsBlurb",
    create: "enrollments",
    columns: [
      { key: "ref", label: "ref", kind: "mono" },
      { key: "student", label: "name" },
      { key: "faculty", label: "faculty" },
      { key: "category", label: "category", kind: "category" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["ref", "student", "studentId", "faculty", "course"],
    filters: [
      { key: "status", label: "status", options: STATUS_OPTIONS },
      { key: "faculty", label: "faculty", from: "faculties" }
    ]
  },
  classrooms: {
    collection: "classrooms",
    blurb: "classroomsBlurb",
    create: "classrooms",
    columns: [
      { key: "name", label: "room" },
      { key: "building", label: "building" },
      { key: "capacity", label: "capacity" },
      { key: "type", label: "type" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "building", "type"],
    filters: [{ key: "status", label: "status", options: ACTIVE_OPTIONS }]
  },
  timetable: {
    collection: "timetable",
    blurb: "timetableBlurb",
    columns: [
      { key: "day", label: "day", i18n: true },
      { key: "time", label: "time" },
      { key: "course", label: "course", kind: "mono" },
      { key: "room", label: "room" },
      { key: "lecturer", label: "lecturer" }
    ],
    search: ["day", "daySo", "course", "courseSo", "room", "lecturer"],
    filters: [{ key: "day", label: "day", options: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] }]
  },
  results: {
    collection: "results",
    blurb: "resultsBlurb",
    create: "results",
    columns: [
      { key: "student", label: "name" },
      { key: "course", label: "course", kind: "mono" },
      { key: "score", label: "score" },
      { key: "grade", label: "grade", kind: "status" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["student", "studentId", "course", "grade"],
    filters: [{ key: "status", label: "status", options: ["published", "draft"] }]
  },
  users: {
    collection: "users",
    blurb: "usersBlurb",
    create: "users",
    columns: [
      { key: "name", label: "name" },
      { key: "email", label: "email" },
      { key: "role", label: "role", kind: "role" },
      { key: "status", label: "status", kind: "status" }
    ],
    search: ["name", "email", "role"],
    filters: [{ key: "role", label: "role", options: ["superadmin", "registrar", "lecturer", "student"] }]
  },
  roles: {
    collection: "roles",
    blurb: "rolesBlurb",
    columns: [
      { key: "role", label: "role", kind: "role" },
      { key: "description", label: "description", i18n: true }
    ],
    search: ["role", "description", "descriptionSo"],
    filters: []
  },
  logs: {
    collection: "logs",
    blurb: "logsBlurb",
    columns: [
      { key: "when", label: "when" },
      { key: "actor", label: "actor" },
      { key: "action", label: "action", i18n: true }
    ],
    search: ["when", "actor", "action", "actionSo"],
    filters: []
  }
};

export const FORMS = {
  students: {
    title: "registerStudent",
    collection: "students",
    fields: [
      { name: "name", label: "fullName", required: true, min: 3 },
      { name: "id", label: "studentId", required: true, pattern: /^DEMO-\d{4}-\d{4}$/, patternKey: "invalidId" },
      { name: "email", label: "email", type: "email", required: true },
      { name: "faculty", label: "faculty", type: "select", from: "faculties", required: true },
      { name: "department", label: "department", type: "select", from: "departments", required: true },
      { name: "level", label: "level", type: "select", options: ["Year 1", "Year 2", "Year 3", "Year 4"], required: true },
      { name: "status", label: "status", type: "select", options: STATUS_OPTIONS, required: true }
    ]
  },
  lecturers: {
    title: "addLecturer",
    collection: "lecturers",
    fields: [
      { name: "name", label: "fullName", required: true, min: 3 },
      { name: "email", label: "email", type: "email", required: true },
      { name: "faculty", label: "faculty", type: "select", from: "faculties", required: true },
      { name: "department", label: "department", type: "select", from: "departments", required: true },
      { name: "status", label: "status", type: "select", options: ACTIVE_OPTIONS, required: true }
    ]
  },
  faculties: {
    title: "addFaculty",
    collection: "faculties",
    fields: [
      { name: "name", label: "faculty", required: true, min: 3 },
      { name: "dean", label: "dean", required: true, min: 3 },
      { name: "status", label: "status", type: "select", options: ACTIVE_OPTIONS, required: true }
    ]
  },
  departments: {
    title: "addDepartment",
    collection: "departments",
    fields: [
      { name: "name", label: "department", required: true, min: 3 },
      { name: "faculty", label: "faculty", type: "select", from: "faculties", required: true },
      { name: "status", label: "status", type: "select", options: ACTIVE_OPTIONS, required: true }
    ]
  },
  years: {
    title: "addYear",
    collection: "years",
    fields: [
      { name: "label", label: "year", required: true, min: 3 },
      { name: "status", label: "status", type: "select", options: ["active", "closed"], required: true }
    ]
  },
  semesters: {
    title: "addSemester",
    collection: "semesters",
    fields: [
      { name: "name", label: "semester", required: true, min: 3 },
      { name: "year", label: "year", type: "select", from: "years", required: true },
      { name: "status", label: "status", type: "select", options: ["registered", "inProgress", "completed"], required: true }
    ]
  },
  courses: {
    title: "addCourse",
    collection: "courses",
    fields: [
      { name: "code", label: "code", required: true, min: 3 },
      { name: "name", label: "course", required: true, min: 3 },
      { name: "nameSo", label: "somaliName" },
      { name: "credits", label: "credits", type: "number", minNum: 1, maxNum: 8, required: true },
      { name: "faculty", label: "faculty", type: "select", from: "faculties", required: true },
      { name: "category", label: "category", type: "select", options: ["core", "elective", "lab"], required: true },
      { name: "lecturer", label: "lecturer", type: "select", from: "lecturers", required: true }
    ]
  },
  offerings: {
    title: "newOffering",
    collection: "offerings",
    fields: [
      { name: "course", label: "course", type: "select", from: "courses", required: true },
      { name: "lecturer", label: "lecturer", type: "select", from: "lecturers", required: true },
      { name: "semester", label: "semester", required: true, min: 3 },
      { name: "section", label: "section", required: true },
      { name: "seats", label: "seats", type: "number", minNum: 1, maxNum: 500, required: true },
      { name: "status", label: "status", type: "select", options: OPEN_OPTIONS, required: true }
    ]
  },
  enrollments: {
    title: "addEnrollment",
    collection: "enrollments",
    fields: [
      { name: "studentId", label: "studentId", type: "select", from: "students", required: true },
      { name: "course", label: "course", type: "select", from: "courses", required: true },
      { name: "category", label: "category", type: "select", options: ["core", "elective", "lab"], required: true },
      { name: "status", label: "status", type: "select", options: STATUS_OPTIONS, required: true }
    ]
  },
  classrooms: {
    title: "addClassroom",
    collection: "classrooms",
    fields: [
      { name: "name", label: "room", required: true, min: 3 },
      { name: "building", label: "building", required: true, min: 3 },
      { name: "capacity", label: "capacity", type: "number", minNum: 1, maxNum: 500, required: true },
      { name: "type", label: "type", type: "select", options: ["Lecture", "Laboratory", "Hall"], required: true },
      { name: "status", label: "status", type: "select", options: ACTIVE_OPTIONS, required: true }
    ]
  },
  announcements: {
    title: "postAnnouncement",
    collection: "announcements",
    fields: [
      { name: "title", label: "title", required: true, min: 3 },
      { name: "titleSo", label: "somaliName" },
      { name: "body", label: "body", type: "textarea", required: true, min: 3 },
      { name: "bodySo", label: "somaliBody" },
      { name: "tag", label: "tag", type: "select", options: ["Academic", "Campus"], required: true },
      { name: "audience", label: "audience", type: "select", options: ["all", "staff", "student"], required: true }
    ]
  },
  results: {
    title: "recordResult",
    collection: "results",
    fields: [
      { name: "studentId", label: "studentId", type: "select", from: "students", required: true },
      { name: "course", label: "course", type: "select", from: "courses", required: true },
      { name: "score", label: "score", type: "number", minNum: 0, maxNum: 100, required: true },
      { name: "status", label: "status", type: "select", options: ["published", "draft"], required: true }
    ]
  },
  users: {
    title: "addUser",
    collection: "users",
    fields: [
      { name: "name", label: "fullName", required: true, min: 3 },
      { name: "email", label: "email", type: "email", required: true },
      { name: "role", label: "role", type: "select", options: ["superadmin", "registrar", "lecturer", "student"], required: true },
      { name: "status", label: "status", type: "select", options: ACTIVE_OPTIONS, required: true }
    ]
  }
};

export function textOf(row, key, lang) {
  if (!row) return "";
  if (lang === "so" && row[`${key}So`]) return row[`${key}So`];
  return row[key] ?? "";
}

export function audienceRows(rows, account) {
  return rows.filter((row) => {
    if (row.studentId && account.studentId && row.studentId !== account.studentId) return false;
    if (row.studentId && !account.studentId) return false;
    if (account.role === "student" && row.audience === "staff") return false;
    if (account.role !== "student" && row.audience === "student") return false;
    return true;
  });
}

export function courseCodesFor(account, records) {
  if (account.role === "student") {
    return new Set(records.enrollments.filter((row) => row.studentId === account.studentId).map((row) => row.course));
  }
  if (account.role === "lecturer") {
    const taught = records.offerings.filter((row) => row.lecturer === account.name).map((row) => row.course);
    const listed = records.courses.filter((row) => row.lecturer === account.name).map((row) => row.code);
    return new Set([...taught, ...listed]);
  }
  return null;
}

export function rowsFor(pageId, records, account) {
  const spec = RESOURCES[pageId];
  if (!spec) return [];
  let rows = records[spec.collection] || [];
  const codes = courseCodesFor(account, records);
  if (codes && ["courses", "offerings", "timetable", "results"].includes(pageId)) {
    rows = rows.filter((row) => codes.has(row.course) || codes.has(row.code));
  }
  if (account.role === "student" && pageId === "enrollments") {
    rows = rows.filter((row) => row.studentId === account.studentId);
  }
  if (pageId === "announcements" || pageId === "notifications") {
    rows = audienceRows(rows, account);
  }
  return rows;
}

function countStatus(rows, status) {
  return rows.filter((row) => row.status === status).length;
}

export function statsFor(account, records) {
  if (account.role === "student") {
    const mine = records.enrollments.filter((row) => row.studentId === account.studentId);
    const codes = new Set(mine.map((row) => row.course));
    const credits = records.courses.filter((row) => codes.has(row.code)).reduce((sum, row) => sum + Number(row.credits || 0), 0);
    const classes = records.timetable.filter((row) => codes.has(row.course)).length;
    const scores = records.results.filter((row) => row.studentId === account.studentId).length;
    const notes = audienceRows(records.announcements, account).length;
    const alerts = audienceRows(records.notifications, account).filter((row) => row.unread).length;
    return [
      { label: "myCourses", value: codes.size, icon: "courses", tone: "teal", page: "courses" },
      { label: "credits", value: credits, icon: "results", tone: "blue", page: "courses" },
      { label: "upcoming", value: classes, icon: "timetable", tone: "amber", page: "timetable" },
      { label: "results", value: scores, icon: "results", tone: "green", page: "results" },
      { label: "announcements", value: notes, icon: "announcements", tone: "slate", page: "announcements" },
      { label: "unread", value: alerts, icon: "notifications", tone: "red", page: "notifications" }
    ];
  }
  const people = account.role === "lecturer"
    ? records.enrollments.filter((row) => courseCodesFor(account, records).has(row.course))
    : records.students;
  const totalLabel = account.role === "lecturer" ? "enrollments" : "totalStudents";
  return [
    { label: totalLabel, value: people.length, icon: "students", tone: "teal", page: account.role === "lecturer" ? "courses" : "students" },
    { label: "registered", value: countStatus(people, "registered"), icon: "enrollments", tone: "blue", page: "enrollments" },
    { label: "inProgress", value: countStatus(people, "inProgress"), icon: "timetable", tone: "amber", page: "enrollments" },
    { label: "completed", value: countStatus(people, "completed"), icon: "results", tone: "green", page: "results" },
    { label: "deferred", value: countStatus(people, "deferred"), icon: "logs", tone: "slate", page: "enrollments" },
    { label: "withdrawn", value: countStatus(people, "withdrawn"), icon: "close", tone: "red", page: "enrollments" }
  ].map((item) => (
    account.role === "lecturer" && !navFor(account.role).some((nav) => nav.id === item.page)
      ? { ...item, page: "dashboard" }
      : item
  ));
}

export function recentFor(account, records) {
  if (account.role === "student") {
    return {
      title: "recentStudent",
      target: "courses",
      columns: [
        { key: "ref", label: "ref", kind: "mono" },
        { key: "course", label: "course", kind: "mono" },
        { key: "faculty", label: "faculty" },
        { key: "category", label: "category", kind: "category" },
        { key: "status", label: "status", kind: "status" }
      ],
      rows: records.enrollments.filter((row) => row.studentId === account.studentId)
    };
  }
  if (account.role === "lecturer") {
    const codes = courseCodesFor(account, records);
    return {
      title: "recentLecturer",
      target: "courses",
      columns: [
        { key: "code", label: "code", kind: "mono" },
        { key: "name", label: "course", i18n: true },
        { key: "faculty", label: "faculty" },
        { key: "category", label: "category", kind: "category" },
        { key: "credits", label: "credits" }
      ],
      rows: records.courses.filter((row) => codes.has(row.code))
    };
  }
  return {
    title: "recent",
    target: "enrollments",
    columns: [
      { key: "ref", label: "ref", kind: "mono" },
      { key: "student", label: "name" },
      { key: "faculty", label: "faculty" },
      { key: "category", label: "category", kind: "category" },
      { key: "status", label: "status", kind: "status" }
    ],
    rows: records.enrollments
  };
}

export function summaryFor(account, records) {
  const source = account.role === "student"
    ? records.enrollments.filter((row) => row.studentId === account.studentId)
    : account.role === "lecturer"
      ? records.enrollments.filter((row) => courseCodesFor(account, records).has(row.course))
      : records.enrollments;
  return [
    { tone: "green", label: "completed", value: countStatus(source, "completed") },
    { tone: "amber", label: "inProgress", value: countStatus(source, "inProgress") },
    { tone: "slate", label: "deferred", value: countStatus(source, "deferred") }
  ];
}

export function actionsFor(role) {
  if (role === "student") {
    return [
      { label: "myTimetable", icon: "timetable", page: "timetable", primary: true },
      { label: "myResults", icon: "results", page: "results" },
      { label: "announcements", icon: "announcements", page: "announcements" }
    ];
  }
  if (role === "lecturer") {
    return [
      { label: "recordResult", icon: "plus", form: "results", primary: true },
      { label: "postAnnouncement", icon: "announcements", form: "announcements" },
      { label: "timetable", icon: "timetable", page: "timetable" }
    ];
  }
  return [
    { label: "registerStudent", icon: "plus", form: "students", primary: true },
    { label: "addLecturer", icon: "lecturers", form: "lecturers" },
    { label: "newOffering", icon: "offerings", form: "offerings" }
  ];
}

export function fieldOptions(field, records, values) {
  if (field.options) return field.options.map((value) => ({ value, label: value }));
  if (field.from === "faculties") return records.faculties.map((row) => ({ value: row.name, label: row.name }));
  if (field.from === "departments") {
    return records.departments
      .filter((row) => !values.faculty || row.faculty === values.faculty)
      .map((row) => ({ value: row.name, label: row.name }));
  }
  if (field.from === "years") return records.years.map((row) => ({ value: row.label, label: row.label }));
  if (field.from === "lecturers") return records.lecturers.map((row) => ({ value: row.name, label: row.name }));
  if (field.from === "courses") return records.courses.map((row) => ({ value: row.code, label: `${row.code} · ${row.name}` }));
  if (field.from === "students") return records.students.map((row) => ({ value: row.id, label: `${row.id} · ${row.name}` }));
  return [];
}

function gradeFor(score) {
  if (score >= 85) return "distinction";
  if (score >= 50) return "pass";
  return "fail";
}

function nextRef(records) {
  const nums = records.enrollments.map((row) => Number(String(row.ref).split("-").pop())).filter((n) => !Number.isNaN(n));
  const next = Math.max(1400, ...nums) + 1;
  return `EN-2026-${String(next).padStart(4, "0")}`;
}

export function createRecord(formId, values, records) {
  const form = FORMS[formId];
  const row = {};
  form.fields.forEach((field) => {
    row[field.name] = field.type === "number" ? Number(values[field.name]) : String(values[field.name] ?? "").trim();
  });
  if (formId === "students" && records.students.some((item) => item.id.toLowerCase() === row.id.toLowerCase())) return { error: "duplicate" };
  if (formId === "courses" && records.courses.some((item) => item.code.toLowerCase() === row.code.toLowerCase())) return { error: "duplicate" };
  if (formId === "users" && records.users.some((item) => item.email.toLowerCase() === row.email.toLowerCase())) return { error: "duplicate" };
  if (formId === "faculties" && records.faculties.some((item) => item.name.toLowerCase() === row.name.toLowerCase())) return { error: "duplicate" };
  if (formId === "enrollments") {
    const student = records.students.find((item) => item.id === row.studentId);
    row.ref = nextRef(records);
    row.student = student ? student.name : row.studentId;
    row.faculty = student ? student.faculty : "";
  }
  if (formId === "results") {
    const student = records.students.find((item) => item.id === row.studentId);
    const course = records.courses.find((item) => item.code === row.course);
    row.student = student ? student.name : row.studentId;
    row.courseSo = course?.nameSo || "";
    row.grade = gradeFor(row.score);
  }
  if (formId === "announcements") {
    row.date = "28 Dec 2026";
    if (!row.audience) row.audience = "all";
  }
  return { collection: form.collection, row };
}

export const CREATE_LABEL = {
  students: "registerStudent",
  lecturers: "addLecturer",
  faculties: "addFaculty",
  departments: "addDepartment",
  years: "addYear",
  semesters: "addSemester",
  courses: "addCourse",
  offerings: "newOffering",
  enrollments: "addEnrollment",
  classrooms: "addClassroom",
  announcements: "postAnnouncement",
  results: "recordResult",
  users: "addUser"
};

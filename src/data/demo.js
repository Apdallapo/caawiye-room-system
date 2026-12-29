/** Fictional demonstration records. Not official university data. */

export const accounts = [
  { role: "superadmin", name: "Amina Yusuf", email: "amina@example.test", password: "demo-admin", initials: "AY" },
  { role: "registrar", name: "Cabdi Nuur", email: "cabdi@example.test", password: "demo-registrar", initials: "CN" },
  { role: "lecturer", name: "A. Nur", email: "nur@example.test", password: "demo-lecturer", initials: "AN" },
  { role: "student", name: "Hodan Warsame", email: "hodan@example.test", password: "demo-student", initials: "HW", studentId: "DEMO-2026-0142" }
];

export const studentProfile = {
  name: "Hodan Warsame",
  id: "DEMO-2026-0142",
  faculty: "Fac. of Engineering",
  department: "Computer Science",
  year: "2026–2027",
  semester: "Semester 1",
  email: "hodan@example.test",
  level: "Year 2"
};

const faculties = [
  { name: "Fac. of Engineering", dean: "Dr. H. Barre", status: "active" },
  { name: "Fac. of Medicine", dean: "Dr. S. Omar", status: "active" },
  { name: "Fac. of Law", dean: "Dr. M. Ali", status: "active" },
  { name: "Fac. of Education", dean: "F. Hassan", status: "active" },
  { name: "Fac. of Economics", dean: "A. Yusuf", status: "active" },
  { name: "Fac. of Agriculture", dean: "N. Aden", status: "active" },
  { name: "Fac. of Science", dean: "L. Mohamed", status: "active" }
];

const departments = [
  { name: "Computer Science", faculty: "Fac. of Engineering", status: "active" },
  { name: "Civil Engineering", faculty: "Fac. of Engineering", status: "active" },
  { name: "Medicine", faculty: "Fac. of Medicine", status: "active" },
  { name: "Law", faculty: "Fac. of Law", status: "active" },
  { name: "Education", faculty: "Fac. of Education", status: "active" },
  { name: "Economics", faculty: "Fac. of Economics", status: "active" },
  { name: "Agriculture", faculty: "Fac. of Agriculture", status: "active" },
  { name: "Mathematics", faculty: "Fac. of Science", status: "active" }
];

const years = [
  { label: "2025–2026", status: "closed" },
  { label: "2026–2027", status: "active" }
];

const semesters = [
  { name: "Semester 1", year: "2025–2026", status: "completed" },
  { name: "Semester 2", year: "2025–2026", status: "completed" },
  { name: "Semester 1", year: "2026–2027", status: "inProgress" },
  { name: "Semester 2", year: "2026–2027", status: "registered" }
];

const lecturers = [
  { name: "A. Nur", email: "nur@example.test", faculty: "Fac. of Engineering", department: "Computer Science", status: "active" },
  { name: "M. Ali", email: "mali@example.test", faculty: "Fac. of Engineering", department: "Computer Science", status: "active" },
  { name: "S. Omar", email: "somar@example.test", faculty: "Fac. of Medicine", department: "Medicine", status: "active" },
  { name: "F. Hassan", email: "fhassan@example.test", faculty: "Fac. of Science", department: "Mathematics", status: "active" },
  { name: "N. Aden", email: "naden@example.test", faculty: "Fac. of Agriculture", department: "Agriculture", status: "active" },
  { name: "L. Mohamed", email: "lmohamed@example.test", faculty: "Fac. of Law", department: "Law", status: "inactive" }
];

const students = [
  { id: "DEMO-2026-0142", name: "Hodan Warsame", email: "hodan@example.test", faculty: "Fac. of Engineering", department: "Computer Science", level: "Year 2", status: "inProgress" },
  { id: "DEMO-2026-0201", name: "Cabdiraxmaan Maxamed", email: "cabdiraxmaan@example.test", faculty: "Fac. of Engineering", department: "Civil Engineering", level: "Year 3", status: "inProgress" },
  { id: "DEMO-2026-0202", name: "Xaawo Cali Warsame", email: "xaawo@example.test", faculty: "Fac. of Medicine", department: "Medicine", level: "Year 2", status: "completed" },
  { id: "DEMO-2026-0203", name: "Mukhtaar Ibraahim", email: "mukhtaar@example.test", faculty: "Fac. of Law", department: "Law", level: "Year 1", status: "registered" },
  { id: "DEMO-2026-0204", name: "Fadumo Axmed", email: "fadumo@example.test", faculty: "Fac. of Education", department: "Education", level: "Year 4", status: "deferred" },
  { id: "DEMO-2026-0205", name: "Cabdi Najiib Xuseen", email: "najiib@example.test", faculty: "Fac. of Economics", department: "Economics", level: "Year 3", status: "completed" },
  { id: "DEMO-2026-0206", name: "Sahra Yuusuf", email: "sahra@example.test", faculty: "Fac. of Agriculture", department: "Agriculture", level: "Year 2", status: "withdrawn" },
  { id: "DEMO-2026-0207", name: "Axmed Cabdullaahi", email: "axmed@example.test", faculty: "Fac. of Science", department: "Mathematics", level: "Year 1", status: "inProgress" },
  { id: "DEMO-2026-0208", name: "Layla Hassan", email: "layla@example.test", faculty: "Fac. of Engineering", department: "Computer Science", level: "Year 2", status: "registered" },
  { id: "DEMO-2026-0209", name: "Yuusuf Barre", email: "yuusuf@example.test", faculty: "Fac. of Medicine", department: "Medicine", level: "Year 4", status: "completed" }
];

const courses = [
  { code: "CSC 204", name: "Database Systems", nameSo: "Nidaamyada Kaydka Xogta", credits: 3, faculty: "Fac. of Engineering", category: "core", lecturer: "A. Nur" },
  { code: "CSC 208", name: "Software Engineering", nameSo: "Injineernimada Software-ka", credits: 4, faculty: "Fac. of Engineering", category: "core", lecturer: "M. Ali" },
  { code: "CSC 212", name: "Computer Networks", nameSo: "Shabakadaha Kombiyuutarka", credits: 3, faculty: "Fac. of Engineering", category: "lab", lecturer: "S. Omar" },
  { code: "MAT 206", name: "Discrete Mathematics", nameSo: "Xisaabta Kala Go'an", credits: 3, faculty: "Fac. of Science", category: "elective", lecturer: "F. Hassan" },
  { code: "LAW 110", name: "Introduction to Law", nameSo: "Hordhaca Sharciga", credits: 3, faculty: "Fac. of Law", category: "core", lecturer: "L. Mohamed" },
  { code: "MED 221", name: "Clinical Skills", nameSo: "Xirfadaha Caafimaadka", credits: 4, faculty: "Fac. of Medicine", category: "lab", lecturer: "S. Omar" },
  { code: "ECO 130", name: "Microeconomics", nameSo: "Dhaqaalaha Yar", credits: 3, faculty: "Fac. of Economics", category: "core", lecturer: "A. Yusuf" },
  { code: "AGR 140", name: "Crop Science", nameSo: "Cilmiga Dalagga", credits: 3, faculty: "Fac. of Agriculture", category: "elective", lecturer: "N. Aden" }
];

const offerings = [
  { course: "CSC 204", lecturer: "A. Nur", semester: "2026–2027 · Semester 1", section: "A", seats: 40, status: "open" },
  { course: "CSC 208", lecturer: "M. Ali", semester: "2026–2027 · Semester 1", section: "A", seats: 35, status: "open" },
  { course: "CSC 212", lecturer: "S. Omar", semester: "2026–2027 · Semester 1", section: "B", seats: 28, status: "open" },
  { course: "MAT 206", lecturer: "F. Hassan", semester: "2026–2027 · Semester 1", section: "A", seats: 45, status: "open" },
  { course: "LAW 110", lecturer: "L. Mohamed", semester: "2026–2027 · Semester 1", section: "A", seats: 50, status: "closed" },
  { course: "MED 221", lecturer: "S. Omar", semester: "2026–2027 · Semester 1", section: "A", seats: 24, status: "open" },
  { course: "ECO 130", lecturer: "A. Yusuf", semester: "2026–2027 · Semester 1", section: "C", seats: 40, status: "draft" },
  { course: "AGR 140", lecturer: "N. Aden", semester: "2026–2027 · Semester 1", section: "A", seats: 30, status: "open" }
];

const enrollments = [
  { ref: "EN-2026-0147", student: "Cabdiraxmaan Maxamed", studentId: "DEMO-2026-0201", faculty: "Fac. of Engineering", course: "CSC 208", category: "core", status: "inProgress" },
  { ref: "EN-2026-0146", student: "Xaawo Cali Warsame", studentId: "DEMO-2026-0202", faculty: "Fac. of Medicine", course: "MED 221", category: "lab", status: "completed" },
  { ref: "EN-2026-0145", student: "Mukhtaar Ibraahim", studentId: "DEMO-2026-0203", faculty: "Fac. of Law", course: "LAW 110", category: "core", status: "registered" },
  { ref: "EN-2026-0144", student: "Fadumo Axmed", studentId: "DEMO-2026-0204", faculty: "Fac. of Education", course: "MAT 206", category: "elective", status: "deferred" },
  { ref: "EN-2026-0143", student: "Cabdi Najiib Xuseen", studentId: "DEMO-2026-0205", faculty: "Fac. of Economics", course: "ECO 130", category: "core", status: "completed" },
  { ref: "EN-2026-0142", student: "Sahra Yuusuf", studentId: "DEMO-2026-0206", faculty: "Fac. of Agriculture", course: "AGR 140", category: "elective", status: "withdrawn" },
  { ref: "EN-2026-0141", student: "Axmed Cabdullaahi", studentId: "DEMO-2026-0207", faculty: "Fac. of Science", course: "MAT 206", category: "elective", status: "inProgress" },
  { ref: "EN-2026-0140", student: "Hodan Warsame", studentId: "DEMO-2026-0142", faculty: "Fac. of Engineering", course: "CSC 204", category: "core", status: "inProgress" },
  { ref: "EN-2026-0139", student: "Hodan Warsame", studentId: "DEMO-2026-0142", faculty: "Fac. of Engineering", course: "CSC 208", category: "core", status: "inProgress" },
  { ref: "EN-2026-0138", student: "Hodan Warsame", studentId: "DEMO-2026-0142", faculty: "Fac. of Engineering", course: "CSC 212", category: "lab", status: "inProgress" },
  { ref: "EN-2026-0137", student: "Hodan Warsame", studentId: "DEMO-2026-0142", faculty: "Fac. of Science", course: "MAT 206", category: "elective", status: "registered" },
  { ref: "EN-2026-0136", student: "Layla Hassan", studentId: "DEMO-2026-0208", faculty: "Fac. of Engineering", course: "CSC 204", category: "core", status: "registered" },
  { ref: "EN-2026-0135", student: "Yuusuf Barre", studentId: "DEMO-2026-0209", faculty: "Fac. of Medicine", course: "MED 221", category: "lab", status: "completed" }
];

const classrooms = [
  { name: "Room A12", building: "Block A", capacity: 40, type: "Lecture", status: "active" },
  { name: "Lab B04", building: "Block B", capacity: 24, type: "Laboratory", status: "active" },
  { name: "Room C08", building: "Block C", capacity: 36, type: "Lecture", status: "active" },
  { name: "Hall A", building: "Main", capacity: 180, type: "Hall", status: "active" },
  { name: "Lab M02", building: "Medicine", capacity: 20, type: "Laboratory", status: "inactive" }
];

const timetable = [
  { course: "CSC 204", courseSo: "Nidaamyada Kaydka Xogta", day: "Monday", daySo: "Isniin", time: "09:00–10:30", room: "Room A12", lecturer: "A. Nur" },
  { course: "CSC 208", courseSo: "Injineernimada Software-ka", day: "Monday", daySo: "Isniin", time: "11:00–12:30", room: "Lab B04", lecturer: "M. Ali" },
  { course: "CSC 212", courseSo: "Shabakadaha Kombiyuutarka", day: "Tuesday", daySo: "Talaado", time: "10:00–11:30", room: "Room C08", lecturer: "S. Omar" },
  { course: "MAT 206", courseSo: "Xisaabta Kala Go'an", day: "Wednesday", daySo: "Arbaco", time: "08:00–09:30", room: "Room A12", lecturer: "F. Hassan" },
  { course: "MED 221", courseSo: "Xirfadaha Caafimaadka", day: "Thursday", daySo: "Khamiis", time: "13:00–15:00", room: "Lab M02", lecturer: "S. Omar" },
  { course: "LAW 110", courseSo: "Hordhaca Sharciga", day: "Tuesday", daySo: "Talaado", time: "14:00–15:30", room: "Hall A", lecturer: "L. Mohamed" }
];

const results = [
  { student: "Hodan Warsame", studentId: "DEMO-2026-0142", course: "CSC 204", courseSo: "Nidaamyada Kaydka Xogta", score: 84, grade: "pass", status: "published" },
  { student: "Hodan Warsame", studentId: "DEMO-2026-0142", course: "CSC 208", courseSo: "Injineernimada Software-ka", score: 89, grade: "distinction", status: "published" },
  { student: "Hodan Warsame", studentId: "DEMO-2026-0142", course: "CSC 212", courseSo: "Shabakadaha Kombiyuutarka", score: 78, grade: "pass", status: "published" },
  { student: "Hodan Warsame", studentId: "DEMO-2026-0142", course: "MAT 206", courseSo: "Xisaabta Kala Go'an", score: 86, grade: "distinction", status: "published" },
  { student: "Xaawo Cali Warsame", studentId: "DEMO-2026-0202", course: "MED 221", courseSo: "Xirfadaha Caafimaadka", score: 91, grade: "distinction", status: "published" },
  { student: "Cabdi Najiib Xuseen", studentId: "DEMO-2026-0205", course: "ECO 130", courseSo: "Dhaqaalaha Yar", score: 73, grade: "pass", status: "published" },
  { student: "Yuusuf Barre", studentId: "DEMO-2026-0209", course: "MED 221", courseSo: "Xirfadaha Caafimaadka", score: 67, grade: "pass", status: "draft" }
];

const announcements = [
  { title: "Semester orientation", titleSo: "Hordhaca semesterka", body: "The demonstration orientation session is scheduled for Monday in Hall A.", bodySo: "Kulanka hordhaca tusaalaha ah wuxuu dhacayaa Isniinta hoolka A.", date: "12 Oct 2026", tag: "Academic", audience: "all" },
  { title: "Library opening hours", titleSo: "Saacadaha maktabadda", body: "The demo library is open from 08:00 to 16:00 on weekdays.", bodySo: "Maktabadda tusaalaha ah waxay furan tahay 08:00 ilaa 16:00 maalmaha shaqada.", date: "10 Oct 2026", tag: "Campus", audience: "all" },
  { title: "Draft timetable published", titleSo: "Jadwal qabyo ah ayaa la daabacay", body: "Review the fictional timetable before the demonstration week.", bodySo: "Dib u eeg jadwalka mala-awaalka ah ka hor toddobaadka tusaalaha.", date: "08 Oct 2026", tag: "Academic", audience: "staff" }
];

const notifications = [
  { title: "Timetable updated", titleSo: "Jadwalka waa la cusboonaysiiyey", body: "Your demo class schedule is available.", bodySo: "Jadwalka fasallada tusaalaha ah waa diyaar.", date: "12 Oct 2026", audience: "student", studentId: "DEMO-2026-0142", unread: true },
  { title: "Welcome to the portal", titleSo: "Ku soo dhowow bogga ardayga", body: "Your demonstration student workspace is ready.", bodySo: "Boggaaga ardayga ee tusaalaha ah waa diyaar.", date: "09 Oct 2026", audience: "student", studentId: "DEMO-2026-0142", unread: true },
  { title: "Enrollment queue", titleSo: "Safka diiwaangelinta", body: "Three fictional enrollment records are waiting for review.", bodySo: "Saddex diiwaan tusaale ah ayaa sugaya dib-u-eegis.", date: "11 Oct 2026", audience: "staff", unread: true },
  { title: "Results batch", titleSo: "Kooxda natiijooyinka", body: "A demonstration results batch is ready to preview.", bodySo: "Koox natiijooyin tusaale ah ayaa diyaar u ah horudhac.", date: "07 Oct 2026", audience: "staff", unread: false }
];

const users = accounts.map((account) => ({
  name: account.name,
  email: account.email,
  role: account.role,
  status: "active"
})).concat([
  { name: "Demo Observer", email: "observer@example.test", role: "registrar", status: "inactive" }
]);

const roles = [
  { role: "superadmin", description: "Preview every demonstration screen, including users and activity logs.", descriptionSo: "Horudhac dhammaan shaashadaha tusaalaha, oo ay ku jiraan isticmaalayaasha iyo diiwaanka." },
  { role: "registrar", description: "Preview academic structure, enrollment and results screens.", descriptionSo: "Horudhac qaab-dhismeedka waxbarashada, diiwaangelinta iyo natiijooyinka." },
  { role: "lecturer", description: "Preview assigned courses, timetable and illustrative results.", descriptionSo: "Horudhac maadooyinka loo qoondeeyay, jadwalka iyo natiijooyinka tusaalaha." },
  { role: "student", description: "Preview one fictional student workspace only.", descriptionSo: "Horudhac hal goob arday oo mala-awaal ah." }
];

const logs = [
  { when: "12 Oct 2026 09:14", actor: "Amina Yusuf", action: "Published a demonstration announcement", actionSo: "Waxay daabacday ogeysiis tusaale ah" },
  { when: "12 Oct 2026 08:02", actor: "Cabdi Nuur", action: "Reviewed fictional enrollment EN-2026-0147", actionSo: "Waxa uu eegay diiwaangelinta mala-awaalka ah EN-2026-0147" },
  { when: "11 Oct 2026 16:40", actor: "A. Nur", action: "Opened the demo timetable", actionSo: "Waxa uu furay jadwalka tusaalaha" },
  { when: "10 Oct 2026 11:05", actor: "Amina Yusuf", action: "Previewed role switching", actionSo: "Waxay horudhacday beddelka doorarka" },
  { when: "09 Oct 2026 13:22", actor: "Cabdi Nuur", action: "Added fictional classroom Lab B04", actionSo: "Waxa uu ku daray fasalka mala-awaalka ah Lab B04" },
  { when: "09 Oct 2026 09:18", actor: "System", action: "Loaded demonstration fixtures", actionSo: "Waxaa la soo raray xogta tusaalaha" }
];

export const seed = {
  faculties,
  departments,
  years,
  semesters,
  lecturers,
  students,
  courses,
  offerings,
  enrollments,
  classrooms,
  timetable,
  results,
  announcements,
  notifications,
  users,
  roles,
  logs
};

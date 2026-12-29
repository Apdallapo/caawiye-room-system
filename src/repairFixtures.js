export const initialRepairs = [
  { ticket: "CR-2026-0047", student: "Cabdiraxmaan Maxamed", faculty: "Fac. of Engineering", category: "Hardware", status: "In Progress", computer: "SNU-LT-1042", issue: "Laptop will not power on", description: "Device shuts down shortly after pressing the power button.", technician: "A. Nur" },
  { ticket: "CR-2026-0046", student: "Xaawo Cali Warsame", faculty: "Fac. of Medicine", category: "Software", status: "Completed", computer: "SNU-LT-1038", issue: "Operating system update", description: "System update repeatedly failed to install.", technician: "M. Ali" },
  { ticket: "CR-2026-0045", student: "Mukhtaar Ibraahim", faculty: "Fac. of Law", category: "Hardware & Software", status: "Received", computer: "SNU-DT-0201", issue: "Slow computer performance", description: "Computer is slow to start and applications freeze.", technician: "Unassigned" },
  { ticket: "CR-2026-0044", student: "Fadumo Axmed", faculty: "Fac. of Education", category: "Software", status: "Completed", computer: "SNU-LT-1042", issue: "Wi-Fi connection drops", description: "Wireless connection disconnects during use.", technician: "A. Nur", returnedAt: "2026-12-25T12:00:00.000Z" },
  { ticket: "CR-2026-0043", student: "Cabdi Najiib Xuseen", faculty: "Fac. of Economics", category: "Hardware", status: "Completed", computer: "SNU-DT-0201", issue: "Keyboard keys not responding", description: "Several keys do not register when pressed.", technician: "M. Ali" },
  { ticket: "CR-2026-0042", student: "Sahra Yuusuf", faculty: "Fac. of Agriculture", category: "Software", status: "Unrepairable", computer: "SNU-LT-1038", issue: "Damaged system files", description: "Repeated repair attempts could not restore the system.", technician: "S. Omar" },
  { ticket: "CR-2026-0041", student: "Axmed Cabdullaahi", faculty: "Fac. of Science", category: "Hardware & Software", status: "In Progress", computer: "SNU-DT-0201", issue: "Unexpected restarts", description: "Computer restarts without warning under load.", technician: "S. Omar" }
].map((repair, index) => {
  const receivedAt = `2026-12-${String(28 - index).padStart(2, "0")}T09:00:00.000Z`;
  const historyByStatus = {
    Received: ["Received"],
    "In Progress": ["Received", "In Progress"],
    Completed: ["Received", "In Progress", "Completed"],
    Unrepairable: ["Received", "In Progress", "Unrepairable"]
  };
  const statusHistory = historyByStatus[repair.status].map((status, step) => ({
    status,
    changedAt: new Date(Date.parse(receivedAt) + step * 60 * 60 * 1000).toISOString(),
    note: step === 0 ? "Ticket received." : `Status changed to ${status}.`
  }));
  return {
    ...repair,
    receivedAt,
    updatedAt: repair.returnedAt || statusHistory[statusHistory.length - 1].changedAt,
    statusHistory
  };
});

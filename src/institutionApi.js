import { apiRequest } from "./apiRequest.js";

export function listFaculties() {
  return apiRequest("/api/faculties");
}

export function createFaculty(input) {
  return apiRequest("/api/faculties", { method: "POST", body: JSON.stringify(input) });
}

export function updateFaculty(id, input) {
  return apiRequest(`/api/faculties/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteFaculty(id) {
  return apiRequest(`/api/faculties/${id}`, { method: "DELETE" });
}

export function createDepartment(input) {
  return apiRequest("/api/departments", { method: "POST", body: JSON.stringify(input) });
}

export function updateDepartment(id, input) {
  return apiRequest(`/api/departments/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteDepartment(id) {
  return apiRequest(`/api/departments/${id}`, { method: "DELETE" });
}

export function listStudents(search = "") {
  return apiRequest(`/api/students${search ? `?q=${encodeURIComponent(search)}` : ""}`);
}

export function listRepairStudents(search = "") {
  return apiRequest(`/api/repair-students${search ? `?q=${encodeURIComponent(search)}` : ""}`);
}

export function createStudent(input) {
  return apiRequest("/api/students", { method: "POST", body: JSON.stringify(input) });
}

export function updateStudent(id, input) {
  return apiRequest(`/api/students/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteStudent(id) {
  return apiRequest(`/api/students/${id}`, { method: "DELETE" });
}

export function listComputers(search = "") {
  return apiRequest(`/api/computers${search ? `?q=${encodeURIComponent(search)}` : ""}`);
}

export function issueComputerTrackingId(id) {
  return apiRequest(`/api/computers/${id}/tracking-id`, { method: "POST" });
}

export function createComputer(input) {
  return apiRequest("/api/computers", { method: "POST", body: JSON.stringify(input) });
}

export function registerComputerWithStudent(input) {
  return apiRequest("/api/computer-registrations", { method: "POST", body: JSON.stringify(input) });
}

export function updateComputer(id, input) {
  return apiRequest(`/api/computers/${id}`, { method: "PATCH", body: JSON.stringify(input) });
}

export function deleteComputer(id) {
  return apiRequest(`/api/computers/${id}`, { method: "DELETE" });
}

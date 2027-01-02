import { apiRequest } from "./apiRequest.js";

export function getSession() {
  return apiRequest("/api/auth/session");
}

export function setupAdmin(input) {
  return apiRequest("/api/auth/setup", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function login(input) {
  return apiRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function logout() {
  return apiRequest("/api/auth/logout", { method: "POST" });
}

export function listUsers() {
  return apiRequest("/api/users");
}

export function getLoginMonitoring() {
  return apiRequest("/api/login-monitoring");
}

export function listTechnicians() {
  return apiRequest("/api/technicians");
}

export function listRepairAssignees() {
  return apiRequest("/api/repair-assignees");
}

export function createUser(input) {
  return apiRequest("/api/users", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateUser(id, input) {
  return apiRequest(`/api/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  });
}

export function deleteUser(id) {
  return apiRequest(`/api/users/${id}`, { method: "DELETE" });
}

export function createCustomerAccount(input) {
  return apiRequest("/api/customer-accounts", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateCustomerAccount(id, input) {
  return apiRequest(`/api/customer-accounts/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input)
  });
}

export function deleteCustomerAccount(id) {
  return apiRequest(`/api/customer-accounts/${id}`, { method: "DELETE" });
}

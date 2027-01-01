import { apiRequest } from "./apiRequest.js";

export function listRepairs() {
  return apiRequest("/api/repairs");
}

export function createRepair(input) {
  return apiRequest("/api/repairs", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function createRepairIntake(input) {
  return apiRequest("/api/repair-intakes", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function updateRepairStatus(ticket, status, note) {
  return apiRequest(`/api/repairs/${encodeURIComponent(ticket)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status, note })
  });
}

export function updateRepairAssignee(ticket, technicianUserId) {
  return apiRequest(`/api/repairs/${encodeURIComponent(ticket)}/assignee`, {
    method: "PATCH",
    body: JSON.stringify({ technicianUserId })
  });
}

export function markRepairReturned(ticket) {
  return apiRequest(`/api/repairs/${encodeURIComponent(ticket)}/pickup`, {
    method: "POST"
  });
}

export function deleteRepair(ticket) {
  return apiRequest(`/api/repairs/${encodeURIComponent(ticket)}`, {
    method: "DELETE"
  });
}

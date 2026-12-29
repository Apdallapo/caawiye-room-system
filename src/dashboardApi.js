import { apiRequest } from "./apiRequest.js";

export function getDashboardSummary() {
  return apiRequest("/api/dashboard");
}

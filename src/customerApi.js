import { apiRequest } from "./apiRequest.js";

export function signUpCustomer(input) {
  return apiRequest("/api/customer-auth/signup", {
    method: "POST",
    body: JSON.stringify(input)
  });
}

export function getCustomerComputer(code) {
  return apiRequest("/api/customer/tracking", {
    method: "POST",
    body: JSON.stringify({ code })
  });
}

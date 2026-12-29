export const repairStatuses = Object.freeze([
  "Received",
  "In Progress",
  "Completed",
  "Unrepairable"
]);

const transitions = Object.freeze({
  Received: ["In Progress"],
  "In Progress": ["Completed", "Unrepairable"],
  Completed: [],
  Unrepairable: []
});

export function getAllowedStatusTransitions(status) {
  return transitions[status] || [];
}

export function transitionRepairStatus(repair, nextStatus, changedAt = new Date().toISOString(), note = "") {
  if (!getAllowedStatusTransitions(repair.status).includes(nextStatus)) {
    throw new Error(`Cannot transition repair from "${repair.status}" to "${nextStatus}".`);
  }

  return {
    ...repair,
    status: nextStatus,
    updatedAt: changedAt,
    statusHistory: [
      ...(repair.statusHistory || []),
      { status: nextStatus, changedAt, note }
    ]
  };
}

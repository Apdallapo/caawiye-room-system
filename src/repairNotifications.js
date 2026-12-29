export function getRecentRepairUpdates(repairs) {
  const timestamp = repair => Date.parse(repair.updatedAt || repair.receivedAt || "") || 0;
  return [...repairs]
    .sort((left, right) => timestamp(right) - timestamp(left))
    .slice(0, 5);
}

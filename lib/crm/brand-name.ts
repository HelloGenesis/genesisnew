/**
 * One key for a brand's name however it's written: "Aditya Birla Sun Life
 * Insurance Co. Ltd." and "aditya birla sun life insurance" match, so a past
 * invoice or the client's record can fill the bill-to details in.
 */
export function brandKey(name: string | null | undefined): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|private|pvt|limited|ltd|llp|inc|company|co|corporation|corp)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

import assert from "node:assert/strict";
import { test } from "node:test";

import { IMPORT_KIND, checkImport, slipFor } from "../lib/crm/payroll-import";

/* Made-up people and amounts only: real salaries never go in the repo. */
const file = (over: Record<string, unknown> = {}) => ({
  kind: IMPORT_KIND,
  version: 1,
  people: [{ key: "a", name: "Test Person", earnings: [{ head: "Basic", amount: 9000 }, { head: "HRA", amount: 1000 }], active: false }],
  slips: [
    { month: "2024-03", person: "a", earnings: [{ head: "Basic", amount: 9000 }, { head: "HRA", amount: 1000 }], deductions: [{ head: "Half Day (1)", amount: 161.29 }], additions: [], net: 9839 },
    { month: "2024-04", person: "a", earnings: [{ head: "Basic", amount: 9000 }, { head: "HRA", amount: 1000 }], deductions: [], additions: [{ head: "Bonus", amount: 500 }], net: 10500, workingDays: 30 },
  ],
  expenses: [{ key: "rent-1", date: "2024-03-01", category: "RENT", description: "Office rent", amount: 1234.5 }],
  ...over,
});

test("a good file checks clean, in paise", () => {
  const c = checkImport(file());
  assert.deepEqual(c.problems, []);
  assert.equal(c.slips.length, 2);
  assert.equal(c.slips[0]!.net, 983_900);
  assert.equal(c.slips[1]!.gross, 1_000_000);
  assert.equal(c.file.expenses[0]!.amount, 123_450);
});

test("a slip whose lines don't come to the net paid is a problem", () => {
  const f = file();
  (f.slips as { net: number }[])[0]!.net = 9900;
  const c = checkImport(f);
  assert.equal(c.slips[0]!.ok, false);
  assert.match(c.problems.join(" "), /come to 9839, not the 9900 paid/);
});

test("wrong kind, unknown person, duplicate slip, bad expense are all caught", () => {
  const f = file({ kind: "x" });
  (f.slips as unknown[]).push({ month: "2024-03", person: "a", earnings: [{ head: "Basic", amount: 1 }], net: 1 }, { month: "2024-03", person: "zz", earnings: [], net: 0 });
  (f.expenses as unknown[]).push({ key: "rent-1", date: "2024-13-01", category: "RENT", description: "x", amount: 5 });
  const p = checkImport(f).problems.join("\n");
  assert.match(p, /Not a payroll import file/);
  assert.match(p, /no person with key "zz"/);
  assert.match(p, /second slip for the same person and month/);
  assert.match(p, /needs a key, date/);
});

test("an imported slip is paid on the month's last day, as written", () => {
  const c = checkImport(file());
  const s = slipFor(c.file.slips[1]!, { id: "e1", name: "Test Person", earnings: [], active: false });
  assert.equal(s.paidOn, "2024-04-30");
  assert.equal(s.halfDays, 0);
  assert.equal(s.absences, 0);
  assert.equal(s.workingDays, 30);
  assert.deepEqual(s.reimbursements, [{ head: "Bonus", amount: 50_000 }]);
});

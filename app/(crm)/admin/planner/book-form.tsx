import { ActionForm } from "@/components/crm/action-form";
import { Field, Select } from "@/components/crm/ui";

import { bookTeam } from "../actions/team";

/** "Assign team" — one form for the planner and the project page. */
export function BookForm({ people, projects, projectId, userId, week }: { people: [string, string][]; projects?: [string, string][]; projectId?: string; userId?: string; week: string }) {
  return (
    <ActionForm action={bookTeam} submit="Book" reset>
      {projectId && <input type="hidden" name="projectId" value={projectId} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Person"><Select name="userId" required defaultValue={userId} options={people} placeholder="Choose" /></Field>
        {!projectId && (
          <Field label="For">
            <select name="kind" defaultValue="WORK" className="crm-input">
              <option value="WORK">Project work</option>
              <option value="LEAVE">Leave</option>
              <option value="HOLIDAY">Holiday</option>
            </select>
          </Field>
        )}
        {!projectId && projects && <Field label="Project" hint="Leave empty for leave or a holiday."><Select name="projectId" options={projects} placeholder="—" /></Field>}
        <Field label="Role"><input name="role" maxLength={80} className="crm-input" placeholder="Editor, motion, producer…" /></Field>
        <Field label="Hours a week"><input name="hours" inputMode="decimal" required className="crm-input" placeholder="20" /></Field>
        <Field label="From the week of"><input type="date" name="from" required defaultValue={week} className="crm-input" /></Field>
        <Field label="For how many weeks"><input name="weeks" type="number" min={1} max={26} defaultValue={1} className="crm-input" /></Field>
      </div>
      <Field label="Note"><input name="note" maxLength={300} className="crm-input" /></Field>
      <div className="flex flex-wrap gap-4 text-[0.875rem] text-ash">
        <label className="flex items-center gap-2"><input type="checkbox" name="tentative" /> Tentative (pencilled in)</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="anyway" /> Book anyway if it puts them over their hours</label>
      </div>
    </ActionForm>
  );
}

import { chooseBook } from "../actions/finance-book";

/** Real books or the demo book (per browser). */
export function BookSwitch({ demo }: { demo: boolean }) {
  return (
    <form action={chooseBook} className="flex items-center gap-1 rounded-full border border-[var(--glass-border)] p-1 text-[0.75rem] font-semibold">
      <button name="book" value="live" aria-pressed={!demo} className={`rounded-full px-3 py-1.5 ${!demo ? "bg-bone text-[var(--crm-bg)]" : "text-ash hover:text-bone"}`}>Real books</button>
      <button name="book" value="demo" aria-pressed={demo} className={`rounded-full px-3 py-1.5 ${demo ? "bg-[#ffc516] text-black" : "text-ash hover:text-bone"}`}>Demo</button>
    </form>
  );
}

"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="crm-btn crm-btn-sm crm-btn-secondary print:hidden">
      <Printer className="size-4" aria-hidden /> Print
    </button>
  );
}

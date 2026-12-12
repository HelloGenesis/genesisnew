import "server-only";

import { getPrisma } from "@/lib/db";
import type { Viewer } from "@/lib/crm/session";
import { brandKey } from "@/lib/crm/brand-name";
import { accountScope, invoiceScope, quoteScope } from "@/lib/crm/scope";

/** The clients an invoice can be filled from: this person's, or all for super admins. */
export async function invoiceAccounts(viewer: Viewer) {
  const rows = await getPrisma().account.findMany({ where: { ...accountScope(viewer), kind: { in: ["BRAND", "AGENCY"] } }, orderBy: { name: "asc" }, take: 500, select: { id: true, name: true, legalName: true, email: true, gstin: true, billingAddress: true, state: true } });
  return rows.map((a) => ({ id: a.id, name: a.name, legalName: a.legalName, email: a.email, gstin: a.gstin, address: a.billingAddress, state: a.state }));
}

/*
 * WHAT'S ALREADY KNOWN ABOUT A BRAND AND ITS PEOPLE (Genesis, 16 Nov 2026: "if
 * a brand or POC is added and the data's already there, it reflects
 * automatically"): the latest billing details for each brand name from past
 * invoices, and each contact's phone and email from past invoices and quotes.
 */
export type KnownBrand = { name: string; email: string | null; gstin: string | null; pan: string | null; address: string | null; place: string; contact: string | null; phone: string | null };
export type KnownContact = { name: string; phone: string | null; email: string | null; brand: string | null };
export async function knownBillTo(viewer: Viewer): Promise<{ brands: KnownBrand[]; contacts: KnownContact[] }> {
  const prisma = getPrisma();
  const [invoices, quotes, accounts] = await Promise.all([
    prisma.invoice.findMany({ where: invoiceScope(viewer), orderBy: { createdAt: "desc" }, take: 400, select: { billToName: true, billToEmail: true, billToGstin: true, billToPan: true, billToAddress: true, placeOfSupply: true, billToContact: true, billToPhone: true } }),
    prisma.quote.findMany({ where: quoteScope(viewer), orderBy: { createdAt: "desc" }, take: 400, select: { contactName: true, contactPhone: true, contactEmail: true, company: true } }),
    prisma.account.findMany({ where: { ...accountScope(viewer), kind: { in: ["BRAND", "AGENCY"] } }, take: 500, select: { name: true, legalName: true, email: true, gstin: true, billingAddress: true, state: true } }),
  ]);
  /*
   * FIELD BY FIELD, NOT JUST THE LAST INVOICE (Genesis, 10 Dec 2026: "not
   * filling up details on its own"): the newest invoice for a brand is often
   * the half-filled one being edited, and it hid the GSTIN and address on the
   * older ones. Each field now takes the newest non-empty value, then the
   * client's record; names match however they're written (lib/crm/brand-name).
   */
  const brands = new Map<string, KnownBrand>();
  const has = (s: string | null | undefined) => Boolean(s && s.trim());
  const merge = (key: string, b: KnownBrand) => {
    if (!key) return;
    const had = brands.get(key);
    if (!had) { brands.set(key, b); return; }
    brands.set(key, {
      name: had.name,
      email: has(had.email) ? had.email : b.email,
      gstin: has(had.gstin) ? had.gstin : b.gstin,
      pan: has(had.pan) ? had.pan : b.pan,
      address: has(had.address) ? had.address : b.address,
      place: has(had.gstin) || !has(b.gstin) ? had.place : b.place,
      contact: has(had.contact) ? had.contact : b.contact,
      phone: has(had.phone) ? had.phone : b.phone,
    });
  };
  for (const i of invoices) merge(brandKey(i.billToName), { name: i.billToName.trim(), email: i.billToEmail, gstin: i.billToGstin, pan: i.billToPan, address: i.billToAddress, place: i.placeOfSupply, contact: i.billToContact, phone: i.billToPhone });
  for (const a of accounts) {
    const b: KnownBrand = { name: (a.legalName ?? a.name).trim(), email: a.email, gstin: a.gstin, pan: null, address: a.billingAddress, place: a.state ?? "Maharashtra", contact: null, phone: null };
    merge(brandKey(a.legalName ?? a.name), b);
    if (a.legalName && brandKey(a.name) !== brandKey(a.legalName)) merge(brandKey(a.name), b);
  }
  const contacts = new Map<string, KnownContact>();
  const add = (name: string | null, phone: string | null, email: string | null, brand: string | null) => {
    const key = (name ?? "").trim().toLowerCase();
    if (!key) return;
    const had = contacts.get(key);
    if (!had) contacts.set(key, { name: name!.trim(), phone, email, brand });
    else contacts.set(key, { ...had, phone: had.phone ?? phone, email: had.email ?? email, brand: had.brand ?? brand });
  };
  for (const i of invoices) add(i.billToContact, i.billToPhone, i.billToEmail, i.billToName);
  for (const q of quotes) add(q.contactName, q.contactPhone, q.contactEmail, q.company);
  return { brands: [...brands.values()], contacts: [...contacts.values()] };
}

export const DEFAULT_TERMS_OLD = [
  "Payment due within 7 days of the invoice date.",
  "Please quote the invoice number with your payment.",
  "Bank: (add Genesis's account name, number, IFSC and branch here, or pay by the link in the email).",
].join("\n");

/** Invoices carry Genesis's standing terms and bank details in the layout itself; this box is for anything extra. */
export const DEFAULT_TERMS = "";

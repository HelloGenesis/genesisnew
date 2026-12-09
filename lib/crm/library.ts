import "server-only";

import { getPrisma } from "@/lib/db";

import { projectRef } from "./catalog";
import { FOLDERS, fileAdmin, invoiceFilesAdmin } from "./files";
import { projectScope } from "./scope";
import type { Viewer } from "./session";

/**
 * FILES AND THE CREATIVE LIBRARY (Genesis, 28 Oct 2026: "Files, Creative
 * Library … all I want here"): everything uploaded to the projects this person
 * can open, in one place, from Genesis's Drive (lib/crm/drive). The projects
 * come through projectScope (and lib/db keeps an agency's CRM apart), so a
 * file is never shown to someone who couldn't open its project. The Creative
 * Library is the images and videos.
 */
export async function libraryFor(viewer: Viewer, media: boolean) {
  const prisma = getPrisma();
  const projects = await prisma.project.findMany({
    where: projectScope(viewer),
    orderBy: { createdAt: "desc" },
    select: { id: true, number: true, name: true, status: true, account: { select: { name: true } } },
  });
  const byId = new Map(projects.map((p) => [p.id, p]));
  /*
   * Invoices' versions and signed copies (lib/crm/archive, Genesis, 9 Dec 2026) belong to no project and are
   * confidential: in Files for admins only, never in the Creative Library.
   */
  const invoiceFiles = invoiceFilesAdmin(viewer) && !media;
  /* Signed copies uploaded before this (and any version not yet listed) join Assets the first time an owner looks. */
  if (invoiceFiles) {
    const kept = await prisma.invoiceFile.findMany({ where: { kind: { in: ["SIGNED", "VERSION"] }, invoice: { workspaceId: null } }, include: { invoice: { select: { number: true, kind: true, accountId: true } } } });
    const listed = new Set((await prisma.driveFile.findMany({ where: { driveId: { in: kept.map((k) => k.driveId) } }, select: { driveId: true } })).map((d) => d.driveId));
    const missing = kept.filter((k) => !listed.has(k.driveId));
    if (missing.length)
      await prisma.driveFile.createMany({
        skipDuplicates: true,
        data: missing.map((k) => ({ driveId: k.driveId, name: k.name, mimeType: k.mimeType, sizeBytes: BigInt(k.size), webViewLink: `/api/crm/invoices/file/${k.id}`, folder: "invoices", audience: "ADMINS" as const, accountId: k.invoice.accountId, uploadedById: k.uploadedById, uploadedAs: "staff", note: `Invoice ${k.invoice.number} · ${(k.caption ?? (k.kind === "SIGNED" ? "Signed copy" : "Version")).replace(/ #[a-f0-9]+$/, "")}`, createdAt: k.createdAt })),
      });
  }
  const files =
    projects.length || invoiceFiles
      ? await prisma.driveFile.findMany({
          /* Admins-only files stay with the admins (lib/crm/files). */
          where: {
            OR: [
              { projectId: { in: projects.map((p) => p.id) }, ...(fileAdmin(viewer) ? {} : { audience: { not: "ADMINS" } }), ...(media ? { OR: [{ mimeType: { startsWith: "image/" } }, { mimeType: { startsWith: "video/" } }] } : {}) },
              ...(invoiceFiles ? [{ projectId: null, folder: "invoices", audience: "ADMINS" as const }] : []),
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 600,
          include: { account: { select: { name: true } } },
        })
      : [];
  const people = await prisma.user.findMany({ where: { id: { in: [...new Set(files.map((f) => f.uploadedById).filter((x): x is string => Boolean(x)))] } }, select: { id: true, name: true, email: true } });
  const who = new Map(people.map((u) => [u.id, u.name ?? u.email]));
  /* Where each file stands in review (sendFileForReview). */
  const reviews = files.length ? await prisma.deliverable.findMany({ where: { fileId: { in: files.map((f) => f.id) } }, orderBy: { createdAt: "desc" }, select: { fileId: true, status: true } }) : [];
  return {
    files: files.map((f) => {
      const p = f.projectId ? byId.get(f.projectId) : undefined;
      return {
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        size: f.sizeBytes === null ? null : Number(f.sizeBytes),
        folder: f.folder,
        folderLabel: f.folder === "invoices" ? "Invoices (confidential)" : (FOLDERS.find((x) => x.key === f.folder)?.label ?? f.folder),
        projectId: p?.id ?? "",
        project: p ? `${projectRef(p.number)} ${p.name}` : (f.note ?? "Invoice"),
        client: p?.account.name ?? f.account?.name ?? "—",
        uploader: (f.uploadedById && who.get(f.uploadedById)) || (f.uploadedAs === "staff" ? "Genesis" : f.uploadedAs),
        createdAt: f.createdAt.toISOString(),
        link: f.webViewLink,
        uploadedAs: f.uploadedAs,
        review: reviews.find((r) => r.fileId === f.id)?.status ?? null,
      };
    }),
    /* Where a new upload can go: open projects first, and the folders staff may upload to. */
    projects: [...projects].sort((a, b) => Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE")).map((p) => ({ id: p.id, label: `${projectRef(p.number)} ${p.name}`, client: p.account.name })),
    folders: FOLDERS.filter((f) => f.upload.includes("staff")).map((f) => ({ key: f.key, label: f.label })),
  };
}

export type Library = Awaited<ReturnType<typeof libraryFor>>;

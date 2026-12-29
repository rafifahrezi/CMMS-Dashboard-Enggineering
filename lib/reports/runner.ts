import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type ReportErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "TOO_MANY_ROWS"
  | "REPORT_TIMEOUT";

export class ReportError extends Error {
  code: ReportErrorCode;
  status: number;
  constructor(code: ReportErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ReportError";
    this.code = code;
    this.status = statusFor(code);
  }
}

export function statusFor(code: ReportErrorCode): number {
  if (code === "UNAUTHENTICATED") return 401;
  if (code === "FORBIDDEN") return 403;
  if (code === "NOT_FOUND") return 404;
  if (code === "REPORT_TIMEOUT") return 503;
  return 422;
}

export function reportErrorResponse(error: ReportError): Response {
  return Response.json(
    { error: { code: error.code, message: error.message } },
    { status: error.status, headers: { "Cache-Control": "private, no-store" } },
  );
}

/** Keep guard failures in the same `{ error: { code, message } }` shape as report errors. */
export function reportGuardError(response: Response): Response {
  if (response.status === 401) {
    return reportErrorResponse(new ReportError("UNAUTHENTICATED", "Sesi tidak valid atau sudah berakhir"));
  }
  return reportErrorResponse(new ReportError("FORBIDDEN", "Anda tidak memiliki izin mengakses laporan"));
}

function extractCode(error: unknown): { code?: string; metaCode?: string; message: string } {
  if (!error || typeof error !== "object") return { message: String(error) };
  const record = error as { code?: unknown; meta?: unknown; message?: unknown };
  const meta = record.meta && typeof record.meta === "object"
    ? (record.meta as { code?: unknown })
    : undefined;
  return {
    code: typeof record.code === "string" ? record.code : undefined,
    metaCode: typeof meta?.code === "string" ? meta.code : undefined,
    message: typeof record.message === "string" ? record.message : "",
  };
}

function isTimeout(error: unknown): boolean {
  const { code, metaCode, message } = extractCode(error);
  return (
    code === "57014" ||
    metaCode === "57014" ||
    /57014|statement timeout|canceling statement due to statement timeout/i.test(message)
  );
}

/**
 * Run a report inside a RepeatableRead, READ ONLY transaction with a 10s
 * statement timeout. Two constant SET statements only; no user input.
 */
export async function runInReportTransaction<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '10s'`;
        return run(tx);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: 15_000,
        maxWait: 5_000,
      },
    );
  } catch (error) {
    if (error instanceof ReportError) throw error;
    if (isTimeout(error)) {
      throw new ReportError("REPORT_TIMEOUT", "Laporan melebihi batas waktu; persempit periode atau gedung");
    }
    const { code, message } = extractCode(error);
    if (code === "TOO_MANY_ROWS") {
      throw new ReportError("TOO_MANY_ROWS", "Data terlalu banyak; persempit filter laporan");
    }
    if (code === "INVALID_INPUT") {
      throw new ReportError("INVALID_INPUT", message || "Parameter laporan tidak valid");
    }
    throw error;
  }
}

export const MAX_REPORT_ROWS = 50_000;

/** Fetch bounded rows; throws TOO_MANY_ROWS when the set exceeds the cap. */
export async function boundedRows<T>(query: Promise<T[]>): Promise<T[]> {
  const rows = await query;
  if (rows.length > MAX_REPORT_ROWS) {
    throw new ReportError("TOO_MANY_ROWS", "Data terlalu banyak; persempit filter laporan");
  }
  return rows;
}

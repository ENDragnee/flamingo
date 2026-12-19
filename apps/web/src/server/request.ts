import type { AuditRequest } from "@waldo/audit";

/** What an audit entry records about the request, from its headers. */
export function auditRequestFrom(headers: Headers): AuditRequest {
  return {
    requestId: headers.get("x-request-id") ?? headers.get("x-vercel-id"),
    ipAddress: headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? headers.get("x-real-ip"),
    userAgent: headers.get("user-agent"),
  };
}

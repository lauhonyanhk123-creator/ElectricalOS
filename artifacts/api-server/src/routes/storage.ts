import { Hono } from "hono";
import type { Context } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { documentsTable } from "@workspace/db";
import {
  ObjectStorageService,
  ObjectNotFoundError,
} from "../lib/objectStorage";
import { getUserRole, requireRole } from "../lib/auth.js";
import {
  canElectricianViewDocument,
  getAssignedJobIds,
} from "../lib/jobAccess.js";
import type { AppEnv } from "../types";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

function normalizeMime(raw: string | undefined | null): string {
  return (raw ?? "").split(";")[0].trim().toLowerCase();
}

const RequestUploadUrlBody = z.object({
  name: z.string().min(1).max(255),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  contentType: z.string().min(1).max(128),
});

const RequestUploadUrlResponse = z.object({
  uploadURL: z.string(),
  objectPath: z.string(),
  metadata: z.object({
    name: z.string(),
    size: z.number(),
    contentType: z.string(),
  }),
});

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const router = new Hono<AppEnv>();

function hasValidMagicBytes(bytes: Uint8Array, contentType: string): boolean {
  if (bytes.length < 4)
    return contentType === "text/plain" || contentType === "text/csv";
  switch (contentType) {
    case "application/pdf":
      return (
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46
      );
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      // ZIP header (PK\x03\x04)
      return (
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04
      );
    case "application/msword":
    case "application/vnd.ms-excel":
      // OLE2 Compound File header
      return (
        bytes.length >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0
      );
    default:
      return true;
  }
}

async function readBodyWithLimit(
  stream: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<
  { ok: true; bytes: Uint8Array } | { ok: false; reason: "empty" | "too_large" }
> {
  if (!stream) return { ok: false, reason: "empty" };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return { ok: false, reason: "empty" };
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: out };
}

/** Convert a web Response (from the storage service) into a Hono response. */
function sendWebResponse(_c: Context<AppEnv>, response: Response) {
  const headers = new Headers(response.headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

router.post(
  "/storage/uploads/request-url",
  requireRole("manager"),
  async (c) => {
    const parsed = RequestUploadUrlBody.safeParse(await c.req.json());
    if (!parsed.success) {
      return c.json({ error: "Missing or invalid required fields" }, 400);
    }

    const normalizedType = normalizeMime(parsed.data.contentType);
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(normalizedType)) {
      return c.json(
        {
          error: `Unsupported file type "${normalizedType || "unknown"}". Allowed: PDF, PNG, JPEG, WebP, CSV, TXT, Word, Excel.`,
        },
        400,
      );
    }

    try {
      const { name, size } = parsed.data;
      const objectStorageService = new ObjectStorageService(c.env.DOCS_BUCKET);

      const relayBaseUrl = c.req.path.replace(
        /\/storage\/uploads\/request-url$/,
        "/storage/uploads/direct",
      );
      const { uploadURL, objectPath } = await objectStorageService.getUploadURL(
        {
          relayBaseUrl,
        },
      );
      const objectId = objectPath.split("/").pop() ?? "";
      if (c.env.KV && objectId) {
        await c.env.KV.put(
          `upload-ticket:${objectId}`,
          JSON.stringify({ contentType: normalizedType, maxSize: size }),
          { expirationTtl: 900 },
        ).catch(() => {});
      }

      return c.json(
        RequestUploadUrlResponse.parse({
          uploadURL,
          objectPath,
          metadata: { name, size, contentType: normalizedType },
        }),
      );
    } catch (error) {
      c.get("logger").error({ err: error }, "Error generating upload URL");
      return c.json({ error: "Failed to generate upload URL" }, 500);
    }
  },
);

router.put("/storage/uploads/direct/:id", requireRole("manager"), async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) {
    return c.json({ error: "Invalid upload id" }, 400);
  }

  const contentType = normalizeMime(c.req.header("content-type"));
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(contentType)) {
    return c.json(
      { error: "Unsupported Content-Type for document upload" },
      400,
    );
  }

  const contentLengthHeader = c.req.header("content-length");
  if (contentLengthHeader !== undefined) {
    const declaredSize = Number(contentLengthHeader);
    if (
      !Number.isFinite(declaredSize) ||
      declaredSize <= 0 ||
      declaredSize > MAX_UPLOAD_BYTES
    ) {
      return c.json({ error: "File size exceeds 25 MB limit" }, 413);
    }
  }

  try {
    const objectStorageService = new ObjectStorageService(c.env.DOCS_BUCKET);
    if (await objectStorageService.hasPrivateObject(id)) {
      return c.json({ error: "Upload target already exists" }, 409);
    }

    let effectiveMaxBytes = MAX_UPLOAD_BYTES;
    if (c.env.KV) {
      const rawTicket = await c.env.KV.get(`upload-ticket:${id}`).catch(
        () => null,
      );
      if (!rawTicket) {
        return c.json(
          {
            error:
              "Missing or expired upload ticket. Request a new upload URL.",
          },
          403,
        );
      }
      let ticket: { contentType?: string; maxSize?: number };
      try {
        ticket = JSON.parse(rawTicket) as {
          contentType?: string;
          maxSize?: number;
        };
      } catch {
        return c.json({ error: "Invalid upload ticket" }, 403);
      }
      if (ticket.contentType && ticket.contentType !== contentType) {
        return c.json(
          { error: "Content-Type does not match upload request" },
          400,
        );
      }
      if (
        typeof ticket.maxSize === "number" &&
        Number.isFinite(ticket.maxSize) &&
        ticket.maxSize > 0
      ) {
        effectiveMaxBytes = Math.min(MAX_UPLOAD_BYTES, ticket.maxSize);
      }
    }

    const bodyResult = await readBodyWithLimit(
      c.req.raw.body,
      effectiveMaxBytes,
    );
    if (!bodyResult.ok) {
      if (bodyResult.reason === "too_large") {
        return c.json({ error: "File size exceeds allowed upload limit" }, 413);
      }
      return c.json({ error: "Empty upload body" }, 400);
    }

    if (!hasValidMagicBytes(bodyResult.bytes, contentType)) {
      return c.json(
        { error: "File contents do not match declared Content-Type" },
        400,
      );
    }

    if (c.env.KV) {
      await c.env.KV.delete(`upload-ticket:${id}`).catch(() => {});
    }

    await objectStorageService.putPrivateObject(
      id,
      bodyResult.bytes.buffer as ArrayBuffer,
      contentType,
    );
    return c.json({ ok: true }, 200);
  } catch (error) {
    c.get("logger").error({ err: error }, "Error uploading object");
    return c.json({ error: "Failed to upload object" }, 500);
  }
});

/**
 * GET /storage/public-objects/*
 *
 * Serve public assets. Listed in PUBLIC_PATHS in routes/index.ts.
 */
router.get("/storage/public-objects/:filePath{.+}", async (c) => {
  try {
    const filePath = c.req.param("filePath");
    const objectStorageService = new ObjectStorageService(c.env.DOCS_BUCKET);
    const response =
      await objectStorageService.getPublicObjectResponse(filePath);
    if (!response) {
      return c.json({ error: "File not found" }, 404);
    }
    return sendWebResponse(c, response);
  } catch (error) {
    c.get("logger").error({ err: error }, "Error serving public object");
    return c.json({ error: "Failed to serve public object" }, 500);
  }
});

/**
 * GET /storage/objects/*
 *
 * Serve private object entities to signed-in staff (including electricians who
 * need to view RAMS packs, UKAS calibration certs, and site drawings).
 */
router.get(
  "/storage/objects/:wildcardPath{.+}",
  requireRole("electrician"),
  async (c) => {
    try {
      const wildcardPath = c.req.param("wildcardPath");
      const objectPath = `/objects/${wildcardPath}`;

      if (getUserRole(c) === "electrician") {
        const db = c.get("db");
        const docs = await db
          .select({
            visibility: documentsTable.visibility,
            relatedTo: documentsTable.relatedTo,
            relatedId: documentsTable.relatedId,
          })
          .from(documentsTable)
          .where(eq(documentsTable.filePath, objectPath));
        const assignedJobIds = await getAssignedJobIds(db, c.get("userId"));
        const allowed = docs.some((doc) =>
          canElectricianViewDocument(doc, assignedJobIds),
        );
        if (!allowed) {
          return c.json({ error: "Forbidden" }, 403);
        }
      }

      const objectStorageService = new ObjectStorageService(c.env.DOCS_BUCKET);
      const response =
        await objectStorageService.getPrivateObjectResponse(objectPath);
      return sendWebResponse(c, response);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) {
        c.get("logger").warn({ err: error }, "Object not found");
        return c.json({ error: "Object not found" }, 404);
      }
      c.get("logger").error({ err: error }, "Error serving object");
      return c.json({ error: "Failed to serve object" }, 500);
    }
  },
);

export default router;

import { Hono } from "hono";
import { z } from "zod";
import {
  ObjectStorageService,
  ObjectNotFoundError,
} from "../lib/objectStorage";
import { requireRole } from "../lib/auth.js";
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

/** Convert a web Response (from the storage service) into a Hono response. */
function sendWebResponse(c: any, response: Response) {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return c.body(response.body, response.status, headers);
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

    if (c.env.KV) {
      const rawTicket = await c.env.KV.get(`upload-ticket:${id}`).catch(
        () => null,
      );
      if (rawTicket) {
        try {
          const ticket = JSON.parse(rawTicket) as {
            contentType?: string;
            maxSize?: number;
          };
          if (ticket.contentType && ticket.contentType !== contentType) {
            return c.json(
              { error: "Content-Type does not match upload request" },
              400,
            );
          }
        } catch {
          // ignore malformed ticket
        }
        await c.env.KV.delete(`upload-ticket:${id}`).catch(() => {});
      }
    }

    const buf = await c.req.arrayBuffer();
    if (buf.byteLength === 0) {
      return c.json({ error: "Empty upload body" }, 400);
    }
    if (buf.byteLength > MAX_UPLOAD_BYTES) {
      return c.json({ error: "File size exceeds 25 MB limit" }, 413);
    }

    await objectStorageService.putPrivateObject(id, buf, contentType);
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

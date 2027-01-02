import { googleCreate } from "../_shared/google-create.ts";
/**
 * Upload to Google Drive Edge Function
 *
 * Uploads a file (typically a PDF) to the user's Google Drive.
 * Used for saving work order PDFs to Google Drive for organizations
 * that have connected their Google Workspace.
 *
 * Accepts base64-encoded file content to keep the implementation simple.
 */

import {
  createAdminSupabaseClient,
  createUserSupabaseClient,
  createErrorResponse,
  handleCorsPreflightIfNeeded,
} from "../_shared/supabase-clients.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { GoogleWorkspaceTokenError } from "../_shared/google-workspace-token.ts";
import { trackGoogleDriveExportArtifact } from "../_shared/record-export-artifacts.ts";
import {
  ALLOWED_MIME_TYPES,
  logStep,
  MAX_FILE_SIZE_BYTES,
  sanitizeFilename,
  type UploadRequest,
} from "./gdrive-validation.ts";
import { decodeBase64Content, isDecodedSizeAllowed } from "./gdrive-decode.ts";
import { uploadToDrive } from "./gdrive-upload-api.ts";
import { authorizeDriveUpload } from "./gdrive-auth.ts";
import { resolvePdfUploadParentId } from "./gdrive-upload-destination.ts";
import {
  driveUploadSuccessResponse,
  tokenErrorResponse,
} from "./gdrive-error-responses.ts";

const PDF_EXPORT_CHANNEL = "google_drive";
const PDF_ARTIFACT_KIND = "service_report_pdf";

Deno.serve(async (req) => {
  const corsResponse = handleCorsPreflightIfNeeded(req);
  if (corsResponse) return corsResponse;
  const corsHeaders = getCorsHeaders(req);

  try {
    if (req.method !== "POST") {
      return createErrorResponse("Method not allowed", 405, { req });
    }

    const contentLength = req.headers.get("Content-Length");
    if (contentLength && parseInt(contentLength, 10) >= MAX_FILE_SIZE_BYTES * 1.4) {
      return createErrorResponse("File too large. File must be less than 15 MB.", 413, { req });
    }

    const supabase = createUserSupabaseClient(req);

    let body: UploadRequest;
    try {
      body = await req.json();
    } catch {
      return createErrorResponse("Invalid JSON body", 400, { req });
    }

    const {
      organizationId,
      filename,
      contentBase64,
      mimeType = "application/pdf",
      parentId,
      workOrderId,
    } = body;

    if (!ALLOWED_MIME_TYPES.includes(mimeType as typeof ALLOWED_MIME_TYPES[number])) {
      return createErrorResponse(
        `Unsupported format. Allowed types: ${ALLOWED_MIME_TYPES.join(", ")}`,
        400,
        { req },
      );
    }

    const authResult = await authorizeDriveUpload(req, supabase, organizationId, parentId);
    if (authResult instanceof Response) {
      return authResult;
    }

    const { destination, accessToken, userId } = authResult;

    if (!filename) {
      return createErrorResponse("Missing required field: filename", 400, { req });
    }
    if (!contentBase64) {
      return createErrorResponse("Missing required field: contentBase64", 400, { req });
    }

    if (!isDecodedSizeAllowed(contentBase64)) {
      return createErrorResponse("File too large. File must be less than 15 MB.", 413, { req });
    }

    const sanitizedFilename = sanitizeFilename(filename);
    logStep("Processing upload request", {
      organizationId,
      workOrderId,
      originalFilename: filename,
      sanitizedFilename,
      mimeType,
      contentLength: contentBase64.length,
    });

    let fileBytes: Uint8Array;
    try {
      fileBytes = decodeBase64Content(contentBase64);
    } catch {
      return createErrorResponse(
        "Invalid base64 content. The file data may be corrupted or incorrectly encoded.",
        400,
        { req },
      );
    }

    let uploadParentId = destination.parent_id;
    const warnings: string[] = [];

    if (workOrderId) {
      const resolvedDestination = await resolvePdfUploadParentId(supabase, {
        accessToken,
        organizationId,
        workOrderId,
        destination,
      });
      uploadParentId = resolvedDestination.parentId;
      warnings.push(...resolvedDestination.warnings);
    }

    logStep("Uploading file to Drive", {
      filename: sanitizedFilename,
      size: fileBytes.length,
      parentId: uploadParentId,
    });

    let driveFile;
    try {
      driveFile = await googleCreate(createAdminSupabaseClient(), organizationId, userId,
        ["drive",uploadParentId,sanitizedFilename,contentBase64], () => uploadToDrive(
        accessToken,
        sanitizedFilename,
        fileBytes,
        mimeType,
        uploadParentId,
      ), file => file.id);
    } catch (uploadError) {
      if (uploadError instanceof GoogleWorkspaceTokenError) {
        return tokenErrorResponse(uploadError, corsHeaders);
      }
      throw uploadError;
    }

    const webViewLink = driveFile.webViewLink
      ?? `https://drive.google.com/file/d/${driveFile.id}/view`;

    let replacedPrevious = false;

    if (workOrderId) {
      const adminClient = createAdminSupabaseClient();
      const artifactResult = await trackGoogleDriveExportArtifact(adminClient, {
        organizationId,
        recordId: workOrderId,
        exportChannel: PDF_EXPORT_CHANNEL,
        artifactKind: PDF_ARTIFACT_KIND,
        providerFileId: driveFile.id,
        webViewLink,
        providerParentId: uploadParentId,
        userId,
        accessToken,
      });
      replacedPrevious = artifactResult.replacedPrevious;
      warnings.push(...artifactResult.warnings);
    }

    logStep("Upload complete", { fileId: driveFile.id, webViewLink, replacedPrevious });
    return driveUploadSuccessResponse(
      { ...driveFile, webViewLink },
      corsHeaders,
      { replacedPrevious, warnings: warnings.length > 0 ? warnings : undefined },
    );
  } catch (error) {
    console.error("[UPLOAD-TO-GOOGLE-DRIVE] Upload error:", error);
    const message = error instanceof Error ? error.message : String(error);
    return createErrorResponse(message || "An unexpected error occurred", 500, { req });
  }
});

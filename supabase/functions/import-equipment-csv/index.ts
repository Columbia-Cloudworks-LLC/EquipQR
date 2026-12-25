import { parseImport } from "./input.ts";
/**
 * Import Equipment CSV Edge Function
 *
 * Imports equipment from CSV data into the database.
 * Requires authenticated user with admin/owner role in the organization.
 * Authorizes with the caller, then commits one admin-verified chunk in SQL.
 */

import { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  verifyOrgAdmin,
  createAdminSupabaseClient,
  createErrorResponse,
  createJsonResponse,
} from "../_shared/supabase-clients.ts";
import { handleAuthenticatedExportPost } from "../_shared/export-request-gate.ts";

import { requestDigest } from "../_shared/delivery-claim.ts";

interface MappedRow {
  name?: string;
  manufacturer?: string;
  model?: string;
  serial?: string;
  location?: string;
  last_maintenance?: string;
  customAttributes: Record<string, string | number | boolean | null>;
}

type ColumnMapping = {
  header: string;
  mappedTo:
    | "name"
    | "manufacturer"
    | "model"
    | "serial"
    | "location"
    | "last_maintenance"
    | "custom"
    | "skip";
  customKey?: string;
};

type EquipmentWritePayload = Record<
  string,
  string | Record<string, string | number | boolean | null> | null
>;

interface ExistingEquipmentRow {
  id: string;
  updated_at?: string;
  last_maintenance?: string | null;
  custom_attributes?: Record<string, string | number | boolean | null> | null;
}

interface PreparedRow {
  rowIndex: number;
  mappedRow: MappedRow;
  existing: ExistingEquipmentRow | null;
}

interface ImportFailure {
  row: number;
  reason: string;
}

Deno.serve((req) => handleAuthenticatedExportPost(
  req,
  async ({ supabase, user }) => {
    const body = await parseImport(req).catch(() => null);
    if (!body) return createErrorResponse("Invalid import data", 400);
    const { dryRun, rows, mappings, importId, teamId, organizationId } = body;

    const isAdmin = await verifyOrgAdmin(supabase, user.id, organizationId);
    if (!isAdmin) {
      return createErrorResponse(
        "Only organization admins can import equipment",
        403
      );
    }

    if (dryRun) {
      return await handleDryRun(supabase, organizationId, rows, mappings);
    }

    const { preparedRows, failures } = await prepareImportRows(supabase, organizationId, rows, mappings);
    if (failures.length) return createJsonResponse({ created: 0, merged: 0, failed: rows.length, failures }, 400);
    // Only the revision read under the user's RLS context is sent back for CAS.
    const input = preparedRows.map(({ mappedRow, existing }) => ({
      mappedRow, existing: existing ? { id: existing.id, updated_at: existing.updated_at } : null,
    }));
    const { data, error } = await createAdminSupabaseClient().rpc("apply_import_chunk", {
      p_org: organizationId, p_actor: user.id, p_team: teamId, p_import: importId,
      p_index: body.chunkIndex, p_rows: input, p_bytes: body.bytes, p_cells: body.cells,
      p_digest: await requestDigest([teamId, mappings, rows]),
    });
    if (error) return createErrorResponse("Could not commit import chunk", error.code === "PT409" ? 409 : 503);
    return createJsonResponse(data);
  },
  (error) => {
    console.error("[IMPORT-EQUIPMENT-CSV] Import error:", error);
    return createErrorResponse("An unexpected error occurred", 500);
  },
));

async function handleDryRun(
  supabase: SupabaseClient,
  organizationId: string,
  rows: Record<string, string>[],
  mappings: ColumnMapping[]
) {
  let validCount = 0;
  let willCreate = 0;
  let willMerge = 0;
  let errorCount = 0;
  const sample: Array<{
    rowIndex: number;
    action: "create" | "merge" | "error";
    name?: string;
    manufacturer?: string;
    model?: string;
    serial?: string;
    location?: string;
    last_maintenance?: string;
    customAttributes: Record<string, string | number | boolean | null>;
    error?: string;
  }> = [];
  const warnings: string[] = [];
  const errors: Array<{ row: number; reason: string }> = [];

  for (let i = 0; i < Math.min(rows.length, 100); i++) {
    const row = rows[i];
    const mappedRow = mapRow(row, mappings);

    try {
      const validation = validateRow(mappedRow);
      if (!validation.valid) {
        errorCount++;
        errors.push({ row: i + 1, reason: validation.error || "Invalid row" });
        sample.push({
          rowIndex: i,
          action: "error",
          ...mappedRow,
          error: validation.error,
        });
        continue;
      }

      const existing = await findExistingEquipment(
        supabase,
        organizationId,
        mappedRow
      );

      if (existing) {
        willMerge++;
        sample.push({
          rowIndex: i,
          action: "merge",
          ...mappedRow,
        });
      } else {
        willCreate++;
        sample.push({
          rowIndex: i,
          action: "create",
          ...mappedRow,
        });
      }

      validCount++;
    } catch (error) {
      errorCount++;
      const errorMsg = error instanceof Error ? error.message : "Unknown error";
      errors.push({ row: i + 1, reason: errorMsg });
      sample.push({
        rowIndex: i,
        action: "error",
        ...mappedRow,
        error: errorMsg,
      });
    }
  }

  return createJsonResponse({
    validCount,
    willCreate,
    willMerge,
    errorCount,
    sample,
    warnings,
    errors,
  });
}

async function prepareImportRows(
  supabase: SupabaseClient,
  organizationId: string,
  rows: Record<string, string>[],
  mappings: ColumnMapping[]
): Promise<{ preparedRows: PreparedRow[]; failures: ImportFailure[] }> {
  const preparedRows: PreparedRow[] = [];
  const failures: ImportFailure[] = [];

  for (let i = 0; i < rows.length; i++) {
    const mappedRow = mapRow(rows[i], mappings);
    const validation = validateRow(mappedRow);

    if (!validation.valid) {
      failures.push({
        row: i + 1,
        reason: validation.error || "Invalid row",
      });
      continue;
    }

    try {
      const existing = await findExistingEquipment(
        supabase,
        organizationId,
        mappedRow
      );
      preparedRows.push({ rowIndex: i, mappedRow, existing });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Unknown error";
      failures.push({ row: i + 1, reason: errorMsg });
    }
  }

  return { preparedRows, failures };
}

function buildUpdateData(
  mappedRow: MappedRow,
  existing: ExistingEquipmentRow
): EquipmentWritePayload {
  const updateData: EquipmentWritePayload = {
    updated_at: new Date().toISOString(),
  };

  if (mappedRow.name && mappedRow.name.trim() !== "") {
    updateData.name = mappedRow.name.trim();
  }

  if (mappedRow.location && mappedRow.location.trim() !== "") {
    updateData.location = mappedRow.location.trim();
  }

  if (Object.keys(mappedRow.customAttributes).length > 0) {
    updateData.custom_attributes = {
      ...((existing.custom_attributes as Record<
        string,
        string | number | boolean | null
      >) || {}),
      ...mappedRow.customAttributes,
    };
  }

  if (mappedRow.last_maintenance) {
    const newDate = new Date(mappedRow.last_maintenance);
    const existingDate = existing.last_maintenance
      ? new Date(existing.last_maintenance as string)
      : null;

    if (!existingDate || newDate > existingDate) {
      updateData.last_maintenance = mappedRow.last_maintenance;
      updateData.last_maintenance_work_order_id = null;
    }
  }

  return updateData;
}

function buildInsertData(
  mappedRow: MappedRow,
  organizationId: string,
  importId: string,
  teamId: string | null
): EquipmentWritePayload {
  const insertData: EquipmentWritePayload = {
    organization_id: organizationId,
    name:
      mappedRow.name ||
      `${mappedRow.manufacturer || ""} ${mappedRow.model || ""}`.trim() ||
      "Imported Equipment",
    manufacturer: mappedRow.manufacturer || "",
    model: mappedRow.model || "",
    serial_number: mappedRow.serial || "",
    status: "active",
    location: mappedRow.location || "Unknown",
    installation_date: new Date().toISOString().split("T")[0],
    custom_attributes: mappedRow.customAttributes,
    import_id: importId,
    team_id: teamId,
  };

  if (mappedRow.last_maintenance) {
    insertData.last_maintenance = mappedRow.last_maintenance;
    insertData.last_maintenance_work_order_id = null;
  }

  return insertData;
}

function formatChunkInsertFailureReason(
  chunkLength: number,
  chunkRowIndices: number[],
  errorDetails: string
): string {
  const firstRow = chunkRowIndices[0] + 1;
  const lastRow = chunkRowIndices[chunkRowIndices.length - 1] + 1;
  return `Bulk insert failed for chunk of ${chunkLength} row${chunkLength === 1 ? "" : "s"} (rows ${firstRow}-${lastRow}). Error: ${errorDetails}`;
}

function mapRow(
  row: Record<string, string>,
  mappings: ColumnMapping[]
): MappedRow {
  const result: MappedRow = {
    customAttributes: Object.create(null),
  };

  for (const mapping of mappings) {
    if (!Object.hasOwn(row, mapping.header)) continue;
    const value = row[mapping.header];
    if (!value || value.trim() === "") continue;

    if (mapping.mappedTo === "custom") {
      result.customAttributes[mapping.customKey || mapping.header] =
        inferType(value);
    } else if (mapping.mappedTo !== "skip") {
      switch (mapping.mappedTo) {
        case "name":
          result.name = value.trim();
          break;
        case "manufacturer":
          result.manufacturer = value.trim();
          break;
        case "model":
          result.model = value.trim();
          break;
        case "serial":
          result.serial = value.trim();
          break;
        case "location":
          result.location = value.trim();
          break;
        case "last_maintenance":
          result.last_maintenance = value.trim();
          break;
      }
    }
  }

  return result;
}

function validateRow(row: MappedRow): { valid: boolean; error?: string } {
  const hasSerial = !!row.serial;
  const hasManufacturer = !!row.manufacturer;
  const hasModel = !!row.model;

  if (hasSerial || (hasManufacturer && hasModel)) {
    return { valid: true };
  }

  return {
    valid: false,
    error:
      "Provide a serial or both manufacturer and model to create a new asset",
  };
}

async function findExistingEquipment(
  supabase: SupabaseClient,
  organizationId: string,
  row: MappedRow
) {
  if (!row.manufacturer || !row.model || !row.serial) {
    return null;
  }

  const { data } = await supabase
    .from("equipment")
    .select("*")
    .eq("organization_id", organizationId)
    .ilike("manufacturer", row.manufacturer)
    .ilike("model", row.model)
    .ilike("serial_number", row.serial)
    .single();

  return data;
}

function inferType(value: string): string | number | boolean {
  const trimmed = value.trim();

  if (["true", "false", "yes", "no"].includes(trimmed.toLowerCase())) {
    return ["true", "yes"].includes(trimmed.toLowerCase());
  }

  const num = Number(trimmed);
  if (!isNaN(num) && isFinite(num) && trimmed !== "") {
    return num;
  }

  return trimmed;
}

export const __testables = {
  mapRow,
  validateRow,
  inferType,
  buildUpdateData,
  buildInsertData,
  formatChunkInsertFailureReason,
};

type Organization = { name: string | null };

// The membership join represents one organization. Some PostgREST clients
// wrap the related row in an array when the relationship is untyped.
export function organizationName(
  joined: Organization | Organization[] | null | undefined,
): string {
  const row = Array.isArray(joined) ? joined[0] : joined;
  return row?.name || "Unknown";
}

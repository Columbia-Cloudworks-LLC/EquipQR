/** Detect PostgREST/Postgres errors when the atomic directory RPC is not deployed yet. */
export function isReconcileRpcSchemaDriftError(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("could not find the function")
    || (normalized.includes("finish_directory_run") && normalized.includes("does not exist"))
    || (normalized.includes("reconcile_google_workspace_directory") && normalized.includes("does not exist"))
    || (normalized.includes("reconcile_google_workspace_directory") && normalized.includes("schema cache"))
    || (normalized.includes("p_sync_started_at") && normalized.includes("does not exist"))
  );
}

type RpcErrorShape = {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
};

export class ReconcileRpcError extends Error {
  readonly code?: string;
  readonly details?: string;
  readonly hint?: string;

  constructor(error: RpcErrorShape) {
    super(error.message ?? "Directory reconcile RPC failed");
    this.name = "ReconcileRpcError";
    this.code = error.code;
    this.details = error.details;
    this.hint = error.hint;
  }
}

export function toReconcileRpcError(error: RpcErrorShape): ReconcileRpcError {
  return new ReconcileRpcError(error);
}

export function formatReconcileErrorForLog(error: unknown): {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
} {
  if (error instanceof ReconcileRpcError) {
    return {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    };
  }

  if (error instanceof Error) {
    return { message: error.message };
  }

  if (typeof error === "object" && error !== null && "message" in error) {
    const rpcError = error as RpcErrorShape;
    return {
      message: String(rpcError.message ?? "Directory reconcile RPC failed"),
      code: rpcError.code,
      details: rpcError.details,
      hint: rpcError.hint,
    };
  }

  return { message: String(error) };
}

export const __gwSyncReconcileTestables = {
  isReconcileRpcSchemaDriftError,
  toReconcileRpcError,
  formatReconcileErrorForLog,
};

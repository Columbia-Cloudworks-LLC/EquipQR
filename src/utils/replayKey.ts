// A logical submission keeps its UUID through concurrent calls and ambiguous
// failures. Acknowledgement retires the intent, so a new identical action is valid.
const pending = new Map<string, string>();

export const beginSubmission = (scope: readonly unknown[]) => {
  const key = JSON.stringify(scope);
  const requestId = pending.get(key) ?? crypto.randomUUID();
  pending.set(key, requestId);
  return {
    requestId,
    acknowledge() {
      if (pending.get(key) === requestId) pending.delete(key);
    },
  };
};

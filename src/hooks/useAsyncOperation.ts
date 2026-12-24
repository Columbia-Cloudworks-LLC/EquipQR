import { useCallback, useRef, useState } from 'react';

type OperationState<T> =
  | { status: 'idle'; data: null }
  | { status: 'pending'; data: T | null }
  | { status: 'success'; data: T }
  | { status: 'failure'; data: null; error: string };

export interface AsyncOperationState<T = unknown> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  isSuccess: boolean;
}

export interface AsyncOperationHook<T = unknown, TArgs extends unknown[] = unknown[]>
  extends AsyncOperationState<T> {
  execute: (...args: TArgs) => Promise<T | null>;
  reset: () => void;
  setData: (data: T) => void;
}

export const useAsyncOperation = <T = unknown, TArgs extends unknown[] = unknown[]>(
  operation: (...args: TArgs) => Promise<T>,
  options: {
    onSuccess?: (data: T) => void;
    onError?: (error: string) => void;
    resetOnExecute?: boolean;
  } = {}
): AsyncOperationHook<T, TArgs> => {
  const [state, setState] = useState<OperationState<T>>({ status: 'idle', data: null });
  // A newer execution, reset or manual result supersedes pending work.
  // Each promise still settles for its caller, but only the current one publishes.
  const revision = useRef(0);

  const execute = useCallback(async (...args: TArgs): Promise<T | null> => {
    const request = ++revision.current;
    setState(prev => ({
      status: 'pending',
      data: options.resetOnExecute ? null : prev.data,
    }));

    try {
      const result = await operation(...args);
      if (request === revision.current) {
        setState({ status: 'success', data: result });
        options.onSuccess?.(result);
      }
      return result;
    } catch (error) {
      if (request === revision.current) {
        const message = error instanceof Error ? error.message : 'Operation failed';
        setState({ status: 'failure', data: null, error: message });
        options.onError?.(message);
      }
      return null;
    }
  }, [operation, options]);

  const reset = useCallback(() => {
    revision.current++;
    setState({ status: 'idle', data: null });
  }, []);

  const setData = useCallback((data: T) => {
    revision.current++;
    setState({ status: 'success', data });
  }, []);

  return {
    data: state.data,
    isLoading: state.status === 'pending',
    error: state.status === 'failure' ? state.error : null,
    isSuccess: state.status === 'success',
    execute,
    reset,
    setData,
  };
};

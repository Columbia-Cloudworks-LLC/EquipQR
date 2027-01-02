import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QRRedirectHandler } from '@/components/qr/QRRedirectHandler';

const triggerFeedback = vi.fn();
const retry = vi.fn();
let accessError: string | null = null;

vi.mock('@/hooks/useScanFeedback', () => ({
  useScanFeedback: () => ({
    prepareFeedback: vi.fn(),
    markPendingFeedback: vi.fn(),
    triggerFeedback,
    triggerPendingFeedback: triggerFeedback,
  }),
}));

let capturedOnComplete: ((path: string) => void) | undefined;

vi.mock('@/hooks/useQRRedirectWithOrgSwitch', () => ({
  useQRRedirectWithOrgSwitch: (opts: { onComplete?: (path: string) => void }) => {
    capturedOnComplete = opts.onComplete;
    return {
      state: {
        isLoading: false,
        needsAuth: false,
        needsOrgSwitch: false,
        canProceed: !accessError,
        error: accessError,
        equipmentInfo: null,
        inventoryInfo: null,
        workOrderInfo: null,
        targetPath: '/dashboard/equipment/x?qr=true',
      },
      isSwitchingOrg: false,
      handleOrgSwitch: vi.fn(),
      retry,
    };
  },
}));

describe('QRRedirectHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedOnComplete = undefined;
    accessError = null;
  });

  it('keeps the access error and retry action visible even with a fallback target', () => {
    accessError = 'Work order not found or access denied';
    render(<MemoryRouter><QRRedirectHandler workOrderId="wo-1" /></MemoryRouter>);
    expect(screen.getByText(accessError)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('calls triggerFeedback when onComplete runs', () => {
    render(
      <MemoryRouter>
        <QRRedirectHandler equipmentId="eq-1" />
      </MemoryRouter>
    );

    act(() => {
      capturedOnComplete?.('/dashboard/equipment/eq-1?qr=true');
    });

    expect(triggerFeedback).toHaveBeenCalledTimes(1);
  });
});

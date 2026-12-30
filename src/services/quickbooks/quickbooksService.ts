/**
 * QuickBooks Integration Service
 * 
 * This module provides service methods for QuickBooks integration,
 * including OAuth session management, connection status, customer mapping,
 * and invoice export functionality.
 * 
 * @module services/quickbooks/quickbooksService
 */

import { supabase } from '@/integrations/supabase/client';
import type { QuickBooksConnectionStatus } from './types';
import type { QuickBooksInvoiceStatus } from '@/features/work-orders/types/workOrder';

/**
 * QuickBooks customer from the API
 */
export interface QuickBooksCustomer {
  Id: string;
  DisplayName: string;
  GivenName?: string;
  FamilyName?: string;
  CompanyName?: string;
  Taxable?: boolean;
  Email?: string;
  Phone?: string;
  Mobile?: string;
  Fax?: string;
  AlternatePhone?: string;
  contacts?: import('./types').QBODerivedContact[];
  BillAddr?: {
    Line1?: string;
    City?: string;
    State?: string;
    Country?: string;
    PostalCode?: string;
  };
  ShipAddr?: {
    Line1?: string;
    City?: string;
    State?: string;
    Country?: string;
    PostalCode?: string;
  };
  // Backward-compat for legacy response shapes.
  PrimaryEmailAddr?: { Address: string };
  PrimaryPhone?: { FreeFormNumber: string };
  Active?: boolean;
}

/**
 * Team-customer mapping record
 */
export interface TeamCustomerMapping {
  id: string;
  organization_id: string;
  team_id: string;
  quickbooks_customer_id: string;
  display_name: string;
  created_at: string;
  updated_at: string;
}

/**
 * Export log record
 */
export interface QuickBooksExportLog {
  id: string;
  organization_id: string;
  work_order_id: string;
  realm_id: string;
  quickbooks_invoice_id: string | null;
  quickbooks_invoice_number: string | null;
  quickbooks_environment: 'sandbox' | 'production' | null;
  status: 'success' | 'error' | 'pending';
  error_message: string | null;
  exported_at: string | null;
  created_at: string;
  updated_at: string;
  intuit_tid: string | null;
  invoice_status?: QuickBooksInvoiceStatus | null;
  invoice_balance_cents?: number | null;
  invoice_last_synced_at?: string | null;
}

/**
 * Result of customer search
 */
export interface CustomerSearchResult {
  success: boolean;
  customers?: QuickBooksCustomer[];
  error?: string;
}


/**
 * Gets the QuickBooks connection status for an organization
 * 
 * Note: This uses a secure RPC function that only returns non-sensitive metadata.
 * OAuth tokens are never exposed to the client.
 * Only admin/owner can view connection status.
 * 
 * @param organizationId - The organization ID to check
 * @returns Connection status object
 */
export async function getConnectionStatus(
  organizationId: string
): Promise<QuickBooksConnectionStatus> {
  // Call secure RPC function that returns only non-sensitive metadata
  // The function enforces admin/owner authorization server-side
  const { data, error } = await supabase
    .rpc('get_quickbooks_connection_status', {
      p_organization_id: organizationId,
    });

  const result = data?.[0];
  if (error || typeof result?.is_connected !== 'boolean') {
    throw new Error('Could not check the QuickBooks connection. Please retry.');
  }
  if (!result.is_connected && !result.review_state) return { isConnected: false };

  return {
    isConnected: result.is_connected,
    companyName: result.company_name ?? undefined,
    environment: result.environment ?? undefined,
    connectionId: result.connection_id ?? undefined,
    reviewState: result.review_state ?? undefined,
    canConfirm: result.can_confirm,
    reviewDeadline: result.review_deadline ?? undefined,
    mappingCount: result.mapping_count,
    switching: result.switching,
    realmId: result.realm_id,
    connectedAt: result.connected_at,
    accessTokenExpiresAt: result.access_token_expires_at,
    refreshTokenExpiresAt: result.refresh_token_expires_at,
    isAccessTokenValid: result.is_access_token_valid,
    isRefreshTokenValid: result.is_refresh_token_valid,
    scopes: result.scopes,
  };
}

export async function updateQuickBooksConnection(
  organizationId: string,
  connectionId: string,
  action: 'confirm' | 'revoke',
  clearLinks = false,
): Promise<'confirmed' | 'revoked' | 'pending'> {
  const { data, error } = await supabase.functions.invoke('quickbooks-connection', {
    body: { organizationId, connectionId, action, clearLinks },
  });
  if (error || (action === 'confirm' ? data?.result !== 'confirmed'
    : data?.result !== 'revoked' && data?.result !== 'pending')) {
    throw new Error('Could not update QuickBooks. Check the latest status and try again.');
  }
  return data.result;
}

/**
 * Gets the QuickBooks customer mapping for a team
 * 
 * @param organizationId - The organization ID
 * @param teamId - The team ID
 * @returns The customer mapping if exists, null otherwise
 */
export async function getTeamCustomerMapping(
  organizationId: string,
  teamId: string
): Promise<TeamCustomerMapping | null> {
  const { data, error } = await supabase
    .from('quickbooks_team_customers')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('team_id', teamId)
    .maybeSingle();

  if (error) {
    console.error('Error fetching team customer mapping:', error);
    return null;
  }

  return data as TeamCustomerMapping | null;
}

/**
 * Searches for QuickBooks customers
 * 
 * @param organizationId - The organization ID (to load credentials)
 * @param query - Optional search query
 * @returns List of matching customers
 */
export async function searchCustomers(
  organizationId: string,
  query?: string,
  options?: { quickbooksCustomerId?: string }
): Promise<CustomerSearchResult> {
  const { data: { session } } = await supabase.auth.getSession();
  
  if (!session) {
    return { success: false, error: 'Not authenticated' };
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  
  const response = await fetch(
    `${supabaseUrl}/functions/v1/quickbooks-search-customers`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        organization_id: organizationId,
        query: query || '',
        quickbooks_customer_id: options?.quickbooksCustomerId ?? undefined,
      }),
    }
  );

  const result = await response.json();

  if (!response.ok) {
    return { 
      success: false, 
      error: result.error || 'Failed to search customers' 
    };
  }

  return {
    success: true,
    customers: result.customers || [],
  };
}

/**
 * Gets export logs for a work order
 * 
 * @param workOrderId - The work order ID
 * @returns List of export logs
 */
export async function getExportLogs(
  workOrderId: string
): Promise<QuickBooksExportLog[]> {
  const { data, error } = await supabase
    .from('quickbooks_export_logs')
    .select('*')
    .eq('work_order_id', workOrderId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching export logs:', error);
    return [];
  }

  return (data || []) as QuickBooksExportLog[];
}

/**
 * Checks if a work order has been previously exported to QuickBooks
 * 
 * @param workOrderId - The work order ID
 * @returns The latest successful export log if exists
 */
export async function getLastSuccessfulExport(
  workOrderId: string
): Promise<QuickBooksExportLog | null> {
  const { data, error } = await supabase
    .from('quickbooks_export_logs')
    .select('*')
    .eq('work_order_id', workOrderId)
    .eq('status', 'success')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Error fetching last successful export:', error);
    return null;
  }

  return data as QuickBooksExportLog | null;
}

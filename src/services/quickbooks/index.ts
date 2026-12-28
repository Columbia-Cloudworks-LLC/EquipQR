/**
 * QuickBooks Integration Services
 *
 * @module services/quickbooks
 */

export {
  generateQuickBooksAuthUrl,
  isQuickBooksConfigured,
} from './auth';

export {
  getConnectionStatus,
  disconnectQuickBooks,
  getTeamCustomerMapping,
  searchCustomers,
  getExportLogs,
  getLastSuccessfulExport,
} from './quickbooksService';

export type { QuickBooksCustomer } from './quickbooksService';

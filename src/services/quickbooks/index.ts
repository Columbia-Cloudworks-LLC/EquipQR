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
  updateQuickBooksConnection,
  getTeamCustomerMapping,
  searchCustomers,
  getExportLogs,
  getLastSuccessfulExport,
} from './quickbooksService';

export type { QuickBooksCustomer } from './quickbooksService';

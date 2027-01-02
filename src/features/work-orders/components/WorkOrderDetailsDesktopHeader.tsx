import React, { useState } from 'react';
import { InvoiceReviewDialog } from './InvoiceReviewDialog';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { WorkOrderDeleteConfirmDialog } from '@/features/work-orders/components/WorkOrderDeleteConfirmDialog';
import { Info, Download, MoreHorizontal, Trash2, CheckCircle2 } from 'lucide-react';
import { getWorkOrderStatusColor, formatStatus } from '@/features/work-orders/utils/workOrderHelpers';
import { WorkOrderDetailsData, PermissionLevels, EquipmentData, PMData } from '@/features/work-orders/types/workOrderDetails';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import PageHeader from '@/components/layout/PageHeader';
import { WorkOrderPDFExportDialog } from './WorkOrderPDFExportDialog';
import { WorkOrderExportMenuContent } from './WorkOrderExportMenuContent';
import { useWorkOrderPDF } from '@/features/work-orders/hooks/useWorkOrderPDFData';
import { useWorkOrderExcelExport } from '@/features/work-orders/hooks/useWorkOrderExcelExport';
import { useGoogleWorkspaceConnectionStatus } from '@/features/organization/hooks/useGoogleWorkspaceConnectionStatus';
import { useGoogleWorkspaceExportDestination } from '@/features/organization/hooks/useGoogleWorkspaceExportDestination';
import { useUnifiedPermissions } from '@/hooks/useUnifiedPermissions';
import { useDeleteWorkOrder } from '@/features/work-orders/hooks/useDeleteWorkOrder';
import { useWorkOrderImageCount } from '@/features/work-orders/hooks/useWorkOrderImageCount';
import { useQuickBooksAccess } from '@/hooks/useQuickBooksAccess';
import { isQuickBooksEnabled } from '@/lib/flags';
import QuickBooksInvoiceStatusBadge from './QuickBooksInvoiceStatusBadge';
import { WorkOrderQuickBooksShortcutButton } from './WorkOrderQuickBooksShortcutButton';
import type { PreventativeMaintenance } from '@/features/pm-templates/services/preventativeMaintenanceService';
import { canExportWorkOrderGoogleDoc } from '@/features/work-orders/utils/googleDocsExportAvailability';

interface WorkOrderDetailsDesktopHeaderProps {
  workOrder: WorkOrderDetailsData;
  formMode: string;
  permissionLevels: PermissionLevels;
  /** Team ID derived from the equipment assigned to this work order */
  equipmentTeamId?: string | null;
  /** Equipment data for PDF export */
  equipment?: EquipmentData | null;
  /** PM data for PDF export */
  pmData?: PreventativeMaintenance | PMData | null;
  /** Organization name for PDF header */
  organizationName?: string;
  /** Organization ID for Excel export */
  organizationId?: string;
}

const formatPriority = (priority: string) => {
  return priority.charAt(0).toUpperCase() + priority.slice(1);
};

export const WorkOrderDetailsDesktopHeader: React.FC<WorkOrderDetailsDesktopHeaderProps> = ({
  workOrder,
  formMode,
  permissionLevels,
  equipmentTeamId,
  equipment,
  pmData,
  organizationName,
  organizationId
}) => {
  const [showPDFDialog, setShowPDFDialog] = useState(false);
  const [pdfDialogFocusDrive, setPdfDialogFocusDrive] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [invoiceReviewOpen, setInvoiceReviewOpen] = useState(false);
  const navigate = useNavigate();
  const permissions = useUnifiedPermissions();
  const deleteWorkOrderMutation = useDeleteWorkOrder();
  const { data: imageData } = useWorkOrderImageCount(workOrder?.id);
  const canDelete = permissions.hasRole(['owner', 'admin']);

  const { data: canManageQuickBooks = false } = useQuickBooksAccess();
  const showQuickBooks = isQuickBooksEnabled() && canManageQuickBooks;

  const handleDeleteConfirm = async () => {
    if (!canDelete) return;
    try {
      await deleteWorkOrderMutation.mutateAsync(workOrder.id);
      setShowDeleteDialog(false);
      navigate('/dashboard/work-orders');
    } catch {
      // Error is handled in the mutation
    }
  };

  const { downloadPDF, isGenerating, saveToDrive, isSavingToDrive } = useWorkOrderPDF({
    workOrder,
    equipment: equipment ? {
      id: equipment.id,
      name: equipment.name,
      manufacturer: equipment.manufacturer,
      model: equipment.model,
      serial_number: equipment.serial_number,
      status: equipment.status,
      location: equipment.location,
      customerId: equipment.customer_id ?? null,
    } : null,
    pmData: pmData as PreventativeMaintenance | null,
    organizationName,
    organizationId,
    teamId: equipmentTeamId,
  });

  const {
    exportSingle,
    isExportingSingle,
    exportSingleToDocs,
    isExportingSingleToDocs,
    exportSingleToSheets,
    isExportingSingleToSheets,
    exportSingleCsv,
    isExportingSingleCsv,
    exportSingleDocx,
    isExportingSingleDocx,
  } = useWorkOrderExcelExport(
    organizationId,
    organizationName ?? ''
  );

  const { isConnected: isGoogleWorkspaceConnected, connectionStatus } = useGoogleWorkspaceConnectionStatus({
    organizationId,
  });
  const { destination: googleDocsDestination } = useGoogleWorkspaceExportDestination(organizationId, permissionLevels.isManager);
  const canExportGoogleDoc = canExportWorkOrderGoogleDoc({
    isConnected: isGoogleWorkspaceConnected,
    scopes: connectionStatus?.scopes,
    hasDestination: Boolean(googleDocsDestination),
  });

  const handlePDFExport = async (options: { includeCosts: boolean }) => {
    await downloadPDF(options);
  };

  const handleSaveToDrive = async (options: { includeCosts: boolean }) => {
    await saveToDrive(options);
  };

  const openPdfDialog = (focusDrive: boolean) => {
    setPdfDialogFocusDrive(focusDrive);
    // Defer so nested export dropdowns can close before the dialog opens (Radix focus trap).
    window.setTimeout(() => {
      setShowPDFDialog(true);
    }, 0);
  };

  const truncatedId = workOrder.id.substring(0, 8).toUpperCase();
  const { exportAudience = 'none' } = permissionLevels;
  const canExport = exportAudience !== 'none';
  const showActionsMenu = canExport || showQuickBooks || canDelete;
  const actionsMenuLabel = canDelete || showQuickBooks ? 'Actions' : 'Export';
  const showGoogleDrive = isGoogleWorkspaceConnected && Boolean(googleDocsDestination);
  const showDeleteSeparator = canDelete && (canExport || showQuickBooks);
  const isExportBusy =
    isExportingSingle
    || isExportingSingleToDocs
    || isExportingSingleToSheets
    || isExportingSingleCsv
    || isExportingSingleDocx
    || isGenerating
    || isSavingToDrive;

  return (
    <TooltipProvider>
      <div className="hidden md:block px-4 lg:px-6">
        <PageHeader
          density="compact"
          title={workOrder.title}
          breadcrumbs={[
            { label: 'Work Orders', href: '/dashboard/work-orders' },
            { label: `WO-${truncatedId}` },
          ]}
          meta={
            <>
              <Badge className={getWorkOrderStatusColor(workOrder.status)}>
                {formatStatus(workOrder.status)}
              </Badge>
              <span className="text-sm text-muted-foreground capitalize">
                {formatPriority(workOrder.priority)} Priority
              </span>
              <QuickBooksInvoiceStatusBadge
                status={workOrder.invoice_status}
                invoiceNumber={workOrder.quickbooks_invoice_number}
                balanceCents={workOrder.invoice_balance_cents}
                paidAt={workOrder.invoice_paid_at}
              />
              {workOrder.invoice_last_synced_at &&
                (workOrder.quickbooks_invoice_id || workOrder.quickbooks_invoice_number) &&
                !workOrder.invoice_sync_error && (
                <Badge variant="outline" className="bg-success/15 text-success border-success/30 gap-1 text-xs">
                  <CheckCircle2 className="h-3 w-3" />
                  Synced
                </Badge>
              )}
              {formMode === 'requestor' && !permissionLevels.isManager && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 text-muted-foreground cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>You have limited access to this work order</p>
                  </TooltipContent>
                </Tooltip>
              )}
            </>
          }
          actions={
            <>
              {showQuickBooks && workOrder.status === 'completed' && (
                <WorkOrderQuickBooksShortcutButton
                  workOrderId={workOrder.id}
                  teamId={equipmentTeamId ?? null}
                  workOrderStatus={workOrder.status}
                  onReviewInvoice={() => setInvoiceReviewOpen(true)}
                />
              )}
              {showActionsMenu && (
                <DropdownMenu open={exportMenuOpen} onOpenChange={setExportMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" aria-label={actionsMenuLabel}>
                      {actionsMenuLabel === 'Export' ? (
                        <>
                          <Download className="h-4 w-4 mr-2" />
                          Export
                        </>
                      ) : (
                        <>
                          <MoreHorizontal className="h-4 w-4 mr-2" />
                          Actions
                        </>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <WorkOrderExportMenuContent
                      workOrderId={workOrder.id}
                      workOrderStatus={workOrder.status}
                      equipmentTeamId={equipmentTeamId}
                      exportAudience={exportAudience}
                      showQuickBooks={showQuickBooks}
                      showGoogleDrive={showGoogleDrive}
                      organizationId={organizationId}
                      isManager={permissionLevels.isManager}
                      onOpenPdfDialog={() => openPdfDialog(false)}
                      onOpenDrivePdfDialog={() => openPdfDialog(true)}
                      onReviewInvoice={() => {
                        setExportMenuOpen(false);
                        window.setTimeout(() => setInvoiceReviewOpen(true), 0);
                      }}
                      isGeneratingPdf={isGenerating || isSavingToDrive}
                      onDownloadXlsx={() => exportSingle(workOrder.id)}
                      isExportingXlsx={isExportingSingle}
                      onDownloadCsv={() => exportSingleCsv(workOrder.id)}
                      isExportingCsv={isExportingSingleCsv}
                      onDownloadDocx={() => exportSingleDocx(workOrder.id)}
                      isExportingDocx={isExportingSingleDocx}
                      docxDisabled={!canExportGoogleDoc}
                      onDriveDocs={() => exportSingleToDocs(workOrder.id)}
                      isExportingToDocs={isExportingSingleToDocs}
                      onDriveSheets={() => exportSingleToSheets(workOrder.id)}
                      isExportingToSheets={isExportingSingleToSheets}
                      isExportBusy={isExportBusy}
                    />
                    {canDelete ? (
                      <>
                        {showDeleteSeparator ? <DropdownMenuSeparator /> : null}
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={deleteWorkOrderMutation.isPending}
                          onClick={() => setShowDeleteDialog(true)}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete work order
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          }
        />

        {invoiceReviewOpen && <InvoiceReviewDialog workOrderId={workOrder.id} open onOpenChange={setInvoiceReviewOpen} />}
        <WorkOrderPDFExportDialog
          open={showPDFDialog}
          onOpenChange={setShowPDFDialog}
          onExport={handlePDFExport}
          isExporting={isGenerating}
          showCostsOption={exportAudience === 'admin'}
          isGoogleWorkspaceConnected={exportAudience === 'admin' && isGoogleWorkspaceConnected}
          hasOrganizationDriveDestination={exportAudience === 'admin' && Boolean(googleDocsDestination)}
          onSaveToDrive={exportAudience === 'admin' ? handleSaveToDrive : undefined}
          isSavingToDrive={isSavingToDrive}
          focusDriveAction={pdfDialogFocusDrive}
        />

        <WorkOrderDeleteConfirmDialog
          identity={workOrder}
          open={showDeleteDialog}
          onOpenChange={setShowDeleteDialog}
          imageData={imageData}
          isDeleting={deleteWorkOrderMutation.isPending}
          onConfirm={handleDeleteConfirm}
        />
      </div>
    </TooltipProvider>
  );
};

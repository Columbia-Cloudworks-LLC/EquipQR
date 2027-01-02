import { uniqueImportKeys } from '../../../../supabase/functions/_shared/import-keys';
import React, { useState, useCallback } from 'react';
import Papa from 'papaparse';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useTeams } from '@/features/teams/hooks/useTeamManagement';
import { Upload, CheckCircle } from 'lucide-react';

import { CSVUploadStep } from './csv-import/CSVUploadStep';
import { CSVMappingStep } from './csv-import/CSVMappingStep';
import { CSVPreviewStep } from './csv-import/CSVPreviewStep';
import { CSVSuccessStep } from './csv-import/CSVSuccessStep';

import type { CSVImportState } from '@/types/csvImport';
import { stripBOM, generateImportId, downloadErrorsCSV } from '@/utils/csvImportUtils';

interface ImportCsvWizardProps {
  open: boolean;
  onClose: () => void;
  organizationId: string;
  organizationName: string;
  onSuccess?: () => void;
}

const emptyProgress: CSVImportState['importProgress'] = {
  processed: 0,
  created: 0,
  merged: 0,
  failed: 0,
  total: 0,
  isImporting: false,
  completed: false,
  errors: [],
};

const ImportCsvWizard: React.FC<ImportCsvWizardProps> = ({
  open,
  onClose,
  organizationId,
  organizationName,
  onSuccess
}) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: teams = [] } = useTeams(organizationId);
  
  // Invalidate outstanding file reads and previews on edits, navigation or close.
  const revision = React.useRef(0);
  React.useEffect(() => () => { revision.current++; }, []);
  const [state, setState] = useState<CSVImportState>({
    step: 1,
    file: null,
    parsedData: null,
    headers: [],
    delimiter: ',',
    rowCount: 0,
    mappings: [],
    selectedTeamId: null,
    approval: null,
    importProgress: emptyProgress,
    importId: generateImportId()
  });

  const resetState = useCallback(() => {
    revision.current++;
    setState({
      step: 1,
      file: null,
      parsedData: null,
      headers: [],
      delimiter: ',',
      rowCount: 0,
      mappings: [],
      selectedTeamId: null,
      approval: null,
      importProgress: emptyProgress,
      importId: generateImportId()
    });
  }, []);
  React.useEffect(() => {
    if (state.importProgress.completed) {
      onSuccess?.();
    }
  }, [state.importProgress.completed, onSuccess]);


  const handleClose = useCallback(() => {
    if (state.importProgress.isImporting) {
      toast({
        title: "Import in progress",
        description: "Please wait for the import to complete before closing.",
        variant: "destructive"
      });
      return;
    }
    
    // Closing after a partial import must also refresh rows already written.
    if (state.importProgress.processed > 0) {
      queryClient.invalidateQueries({ queryKey: ['equipment', organizationId] });
      queryClient.invalidateQueries({ queryKey: ['equipment-optimized', organizationId] });
    }
    
    resetState();
    onClose();
  }, [state.importProgress.isImporting, state.importProgress.processed, resetState, onClose, toast, queryClient, organizationId]);

  const editMapping = (changes: Partial<Pick<CSVImportState, 'mappings' | 'selectedTeamId'>>, step: 1 | 2 = 2) => {
    revision.current++;
    setState(prev => ({ ...prev, ...changes, step, approval: null }));
  };

  const handleFileUpload = useCallback((file: File) => {
    if (!/\.csv$/i.test(file.name) || !['', 'text/csv', 'text/plain', 'application/csv',
      'application/vnd.ms-excel'].includes(file.type.toLowerCase())) {
      toast({ title: 'Choose a CSV file', variant: 'destructive' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) { // 5MB limit
      toast({
        title: "File too large",
        description: "CSV files must be under 5MB.",
        variant: "destructive"
      });
      return;
    }

    const fileRevision = ++revision.current;
    const reader = new FileReader();
    reader.onload = (e) => {
      if (fileRevision !== revision.current) return;
      let content: string;
      try {
        if (!(e.target?.result instanceof ArrayBuffer)) throw new Error();
        content = stripBOM(new TextDecoder('utf-8', { fatal: true }).decode(e.target.result));
        if (content.includes('\0')) throw new Error();
      } catch {
        toast({ title: 'Save the CSV as UTF-8 before uploading', variant: 'destructive' });
        return;
      }
      
      Papa.parse<string[]>(content, {
        header: false,
        skipEmptyLines: true,
        dynamicTyping: false,
        worker: true,
        complete: (results) => {
          if (fileRevision !== revision.current) return;
          if (results.errors.length > 0) {
            toast({
              title: "Parse error",
              description: "Failed to parse CSV file. Please check the format.",
              variant: "destructive"
            });
            return;
          }

          const [headers = [], ...rows] = results.data;
          if (!uniqueImportKeys(headers) || rows.length * headers.length > 1_000_000 ||
              rows.some(row => row.length !== headers.length || row.some(cell => cell.length > 8192))) {
            toast({ title: 'Check column names, row widths and cell sizes', variant: 'destructive' });
            return;
          }
          const data = rows.map(row => Object.fromEntries(headers.map((key, i) => [key, row[i]])));
          
          if (data.length === 0) {
            toast({
              title: "Empty file",
              description: "The CSV file contains no data rows.",
              variant: "destructive"
            });
            return;
          }

          if (data.length > 10000) {
            toast({
              title: "Too many rows",
              description: "CSV files are limited to 10,000 rows maximum.",
              variant: "destructive"
            });
            return;
          }

          const delimiter = results.meta.delimiter || ',';

          setState(prev => ({
            ...prev,
            file,
            parsedData: data,
            headers,
            delimiter,
            rowCount: data.length,
            approval: null,
            step: 2
          }));
        },
        error: (error) => {
          if (fileRevision !== revision.current) return;
          toast({
            title: "Parse error",
            description: error.message || "Failed to parse CSV file.",
            variant: "destructive"
          });
        }
      });
    };

    reader.onerror = () => {
      if (fileRevision !== revision.current) return;
      toast({
        title: "File read error",
        description: "Failed to read the CSV file.",
        variant: "destructive"
      });
    };

    reader.readAsArrayBuffer(file);
  }, [toast]);

  const performDryRun = useCallback(async () => {
    if (state.step !== 2 || !state.parsedData || !state.mappings.length) return;
    const request = ++revision.current;
    const snapshot = {
      organizationId,
      importId: state.importId,
      teamId: state.selectedTeamId,
      rows: state.parsedData,
      mappings: state.mappings.map(mapping => ({ ...mapping })),
    };
    try {
      const { data, error } = await supabase.functions.invoke('import-equipment-csv', {
        body: { ...snapshot, dryRun: true, rows: snapshot.rows.slice(0, 100) },
      });
      if (error) throw new Error(error.message || 'Dry run failed');
      if (request !== revision.current) return;
      setState(prev => ({ ...prev, approval: { snapshot, result: data }, step: 3 }));
    } catch (error) {
      if (request !== revision.current) return;
      console.error('Dry run error:', error);
      toast({
        title: "Dry run failed",
        description: "Failed to validate import data. Please try again.",
        variant: "destructive"
      });
    }
  }, [state, organizationId, toast]);

  const performImport = useCallback(async () => {
    if (state.step !== 3 || state.importProgress.isImporting) return;
    const { snapshot, result } = state.approval;
    if (snapshot.organizationId !== organizationId || result.validCount === 0) return;

    // The server reserves consecutive indices for this approved import ID.
    // Only advance after a response confirms the entire batch.
    const chunkSize = 500;
    let progress = { ...state.importProgress, isImporting: true, total: snapshot.rows.length };
    setState(prev => ({ ...prev, importProgress: progress }));

    try {
      while (progress.processed < snapshot.rows.length) {
        const offset = progress.processed;
        const chunk = snapshot.rows.slice(offset, offset + chunkSize);
        const { data, error } = await supabase.functions.invoke<{
          created: number;
          merged: number;
          failed: number;
          failures: Array<{ row: number; reason: string }>;
        }>('import-equipment-csv', {
          body: { ...snapshot, dryRun: false, rows: chunk, chunkIndex: offset / chunkSize },
        });
        if (error || !data) throw error ?? new Error('Missing import response');

        const confirmed = {
          ...progress,
          processed: offset + chunk.length,
          created: progress.created + data.created,
          merged: progress.merged + data.merged,
          failed: progress.failed + data.failed,
          errors: progress.errors.concat(data.failures.map(f => ({ row: f.row + offset, reason: f.reason }))),
        };
        progress = confirmed;
        setState(prev => ({ ...prev, importProgress: confirmed }));
      }

      setState(prev => ({
        ...prev,
        importProgress: { ...progress, isImporting: false, completed: true },
      }));

      toast({
        title: "Import completed",
        description: `Created: ${progress.created}, Merged: ${progress.merged}, Failed: ${progress.failed}`,
      });

    } catch (error) {
      console.error('Import error:', error);
      setState(prev => ({
        ...prev,
        importProgress: {
          ...prev.importProgress,
          isImporting: false
        }
      }));
      
      toast({
        title: "Import failed",
        description: `Could not confirm the batch starting at row ${progress.processed + 1}. Retry here. If the problem persists, check the equipment list before starting a new import.`,
        variant: "destructive"
      });
    }
  }, [state, organizationId, toast]);

  const getStepIcon = (stepNumber: number) => {
    if (stepNumber < state.step) return <CheckCircle className="w-5 h-5 text-primary" />;
    if (stepNumber === state.step) return <div className="w-5 h-5 rounded-full bg-primary" />;
    return <div className="w-5 h-5 rounded-full bg-muted" />;
  };

  const renderStepContent = () => {
    switch (state.step) {
      case 1:
        return (
          <CSVUploadStep
            onFileUpload={handleFileUpload}
            file={state.file}
            rowCount={state.rowCount}
            delimiter={state.delimiter}
          />
        );
      case 2:
        return (
          <CSVMappingStep
            headers={state.headers}
            mappings={state.mappings}
            onMappingsChange={(mappings) => editMapping({ mappings })}
            teams={teams}
            selectedTeamId={state.selectedTeamId}
            onTeamChange={selectedTeamId => editMapping({ selectedTeamId })}
            onNext={performDryRun}
            onBack={() => editMapping({}, 1)}
          />
        );
      case 3:
        return (
          <CSVPreviewStep
            dryRunResult={state.approval.result}
            onImport={performImport}
            onBack={() => editMapping({}, 2)}
            importProgress={state.importProgress}
            parsedData={state.parsedData}
            onDownloadErrors={() => {
              if (state.approval.result.errors.length) {
                downloadErrorsCSV(state.approval.result.errors, state.approval.snapshot.rows);
              }
            }}
          />
        );
      default:
        return null;
    }
  };

  if (state.importProgress.completed) {
    return (
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="max-w-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <CSVSuccessStep
            importProgress={state.importProgress}
            organizationName={organizationName}
            importId={state.importId}
            selectedTeamId={state.selectedTeamId}
            onClose={handleClose}
            onDownloadErrors={() => {
              if (state.importProgress.errors.length && state.parsedData) {
                downloadErrorsCSV(state.importProgress.errors, state.parsedData);
              }
            }}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-4xl max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="w-5 h-5" />
            Import CSV
          </DialogTitle>
        </DialogHeader>

        {/* Step Indicator */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              {getStepIcon(1)}
              <span className={`text-sm ${state.step >= 1 ? 'text-foreground' : 'text-muted-foreground'}`}>
                Upload
              </span>
            </div>
            <div className="w-8 h-px bg-border" />
            <div className="flex items-center gap-2">
              {getStepIcon(2)}
              <span className={`text-sm ${state.step >= 2 ? 'text-foreground' : 'text-muted-foreground'}`}>
                Map
              </span>
            </div>
            <div className="w-8 h-px bg-border" />
            <div className="flex items-center gap-2">
              {getStepIcon(3)}
              <span className={`text-sm ${state.step >= 3 ? 'text-foreground' : 'text-muted-foreground'}`}>
                Preview & Import
              </span>
            </div>
          </div>
        </div>

        {renderStepContent()}
      </DialogContent>
    </Dialog>
  );
};

export default function ScopedImportCsvWizard(props: ImportCsvWizardProps) {
  return props.open ? <ImportCsvWizard key={props.organizationId} {...props} /> : null;
}

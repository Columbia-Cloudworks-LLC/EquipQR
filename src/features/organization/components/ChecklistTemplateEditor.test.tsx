import { pmIntervalPolicyService } from '@/features/pm-templates/services/pmIntervalPolicyService';
import React from 'react';
import { useChecklistTemplateEditorState } from '../hooks/useChecklistTemplateEditorState';
import { act, renderHook, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { ChecklistTemplateEditor } from './ChecklistTemplateEditor';
import { TestProviders } from '@vitest-harness/utils/TestProviders';

// Mock the PM Templates hooks
const mockCreatePMTemplate = vi.fn();
const mockUpdatePMTemplate = vi.fn();
const saveRules = vi.fn();

vi.mock('@/features/pm-templates/hooks/usePMTemplates', () => ({
  useCreatePMTemplate: () => mockCreatePMTemplate(),
  useUpdatePMTemplate: () => mockUpdatePMTemplate(),
}));

vi.mock('@/features/pm-templates/components/PMTemplateSectionToc', () => ({
  PMTemplateSectionToc: () => <nav data-testid="mock-section-toc" aria-label="Template sections table of contents" />,
}));

vi.mock('@/features/pm-templates/hooks/usePMTemplateCompatibility', () => ({
  usePMTemplateCompatibilityRules: () => ({ data: [], isLoading: false }),
  useBulkSetPMTemplateRules: () => ({ mutateAsync: saveRules, isPending: false }),
}));

vi.mock('@/features/pm-templates/services/pmIntervalPolicyService', () => ({
  pmIntervalPolicyService: {
    upsertPolicy: vi.fn().mockResolvedValue(null),
  },
  policyRowToFormState: vi.fn(() => ({
    mode: 'inherit',
    intervalValue: null,
    intervalType: 'days',
  })),
}));

// Mock toast
vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
  },
}));

const mockTemplate = {
  id: 'template-1',
  name: 'Test Template',
  description: 'Test description',
  template_data: [
    {
      id: 'item-1',
      title: 'Check oil',
      description: 'Check oil level',
      section: 'Engine',
      condition: null,
      required: true,
      notes: ''
    },
    {
      id: 'item-2',
      title: 'Check coolant',
      description: 'Check coolant level',
      section: 'Engine',
      condition: null,
      required: false,
      notes: ''
    }
  ]
};

// Mock return values for hooks
const createMockCreateHook = () => ({
  mutateAsync: vi.fn(),
  isPending: false,
  isError: false,
  error: null,
});

const createMockUpdateHook = () => ({
  mutateAsync: vi.fn(),
  isPending: false,
  isError: false,
  error: null,
});

describe('ChecklistTemplateEditor', () => {
  const defaultProps = {
    onSave: vi.fn(),
    onCancel: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreatePMTemplate.mockReturnValue(createMockCreateHook());
    mockUpdatePMTemplate.mockReturnValue(createMockUpdateHook());
  });

  it.each([false, true])('resumes a failed policy write on the created template (edit before retry %s)', async edit => {
    const create = createMockCreateHook();
    const update = createMockUpdateHook();
    create.mutateAsync.mockResolvedValueOnce({ id: 'saved' }).mockRejectedValue(new Error('Duplicate name'));
    mockCreatePMTemplate.mockReturnValue(create);
    mockUpdatePMTemplate.mockReturnValue(update);
    const upsert = vi.mocked(pmIntervalPolicyService.upsertPolicy);
    upsert.mockRejectedValueOnce(new Error('Timeout'));
    const { result } = renderHook(() => useChecklistTemplateEditorState(defaultProps), { wrapper: TestProviders });
    act(() => {
      result.current.onNameChange('Service');
      result.current.itemMutations.addItem('Engine');
      result.current.onIntervalEnabledChange(true);
      result.current.onIntervalValueChange(30);
    });
    await act(async () => { await result.current.handleSave(); });
    expect(defaultProps.onSave).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledTimes(1);
    if (edit) act(() => result.current.onIntervalValueChange(60));
    await act(async () => { await result.current.handleSave(); });
    expect(create.mutateAsync).toHaveBeenCalledTimes(1);
    expect(update.mutateAsync).toHaveBeenCalledTimes(edit ? 1 : 0);
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert).toHaveBeenLastCalledWith(expect.any(String), { scopeType: 'template', templateId: 'saved' },
      expect.objectContaining({ intervalValue: edit ? 60 : 30 }));
    expect(defaultProps.onSave).toHaveBeenCalledWith('saved');
  });

  it('keeps failed compatibility edits dirty until the main Save succeeds', async () => {
    mockUpdatePMTemplate.mockReturnValue(createMockUpdateHook());
    const { result } = renderHook(() => useChecklistTemplateEditorState({
      ...defaultProps, template: mockTemplate,
    }), { wrapper: TestProviders });
    const rules = [{ manufacturer: 'Acme', model: 'TL1' }];
    act(() => result.current.handleRulesChange(rules));
    expect(result.current.hasUnsavedChanges).toBe(true);
    saveRules.mockRejectedValueOnce(new Error('Offline'));
    await act(async () => { await result.current.handleSave(); });
    expect(defaultProps.onSave).not.toHaveBeenCalled();
    expect(result.current.hasRulesChanges).toBe(true);
    await act(async () => { await result.current.handleSave(); });
    expect(saveRules).toHaveBeenCalledWith({ templateId: 'template-1', rules });
    expect(defaultProps.onSave).toHaveBeenCalledWith('template-1');
  });

  it('autosaves the committed interval instead of the previous render', async () => {
    vi.useFakeTimers();
    try {
      const update = createMockUpdateHook();
      mockUpdatePMTemplate.mockReturnValue(update);
      const { result } = renderHook(() => useChecklistTemplateEditorState({
        ...defaultProps,
        template: { ...mockTemplate, interval_type: 'days', interval_value: 30 },
      }), { wrapper: TestProviders });
      act(() => result.current.onIntervalValueChange(90));
      await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(update.mutateAsync).toHaveBeenCalledTimes(1);
      expect(update.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
        templateId: mockTemplate.id,
        updates: expect.objectContaining({ interval_type: 'days', interval_value: 90 }),
      }));
      expect(result.current.hasUnsavedChanges).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('Component Rendering', () => {
    it('renders create mode correctly', () => {
      render(
        <ChecklistTemplateEditor {...defaultProps} />, 
        { wrapper: TestProviders }
      );

      expect(screen.getByLabelText('Template Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Description (Optional)')).toBeInTheDocument();
      expect(screen.getByText('Create Template')).toBeInTheDocument();
    });

    it('renders edit mode with template data', () => {
      render(
        <ChecklistTemplateEditor 
          template={mockTemplate} 
          {...defaultProps} 
        />, 
        { wrapper: TestProviders }
      );

      expect(screen.getByDisplayValue('Test Template')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Test description')).toBeInTheDocument();
      expect(screen.getByText('Update Template')).toBeInTheDocument();
      const sectionHeaders = screen.getAllByText('Engine');
      expect(sectionHeaders[0]).toBeInTheDocument();
    });
  });

  describe('Form Validation', () => {
    it('requires template name', () => {
      // Mock window.alert
      window.alert = vi.fn();
      
      render(
        <ChecklistTemplateEditor {...defaultProps} />, 
        { wrapper: TestProviders }
      );

      const saveButton = screen.getByText('Create Template');
      fireEvent.click(saveButton);

      expect(window.alert).toHaveBeenCalledWith('Template name is required');
    });

    it('requires at least one section', () => {
      // Mock window.alert
      window.alert = vi.fn();
      
      render(
        <ChecklistTemplateEditor {...defaultProps} />, 
        { wrapper: TestProviders }
      );

      // Fill template name
      fireEvent.change(screen.getByLabelText('Template Name'), {
        target: { value: 'Test Template' }
      });

      const saveButton = screen.getByText('Create Template');
      fireEvent.click(saveButton);

      expect(window.alert).toHaveBeenCalled();
    });

    it('validates form submission successfully', async () => {
      const mockMutateAsync = vi.fn().mockResolvedValue({ id: 'new-template' });
      mockCreatePMTemplate.mockReturnValue({
        mutateAsync: mockMutateAsync,
        isPending: false,
        isError: false,
        error: null,
      });

      render(
        <ChecklistTemplateEditor {...defaultProps} />, 
        { wrapper: TestProviders }
      );

      // Fill in the form
      fireEvent.change(screen.getByLabelText('Template Name'), {
        target: { value: 'New Template' }
      });
      
      fireEvent.change(screen.getByLabelText('Description (Optional)'), {
        target: { value: 'New description' }
      });

      // Open inline Add Section (click Add Section, then type in placeholder and confirm)
      fireEvent.click(screen.getByRole('button', { name: /add section/i }));
      const sectionNameInput = screen.getByPlaceholderText('New section name');
      fireEvent.change(sectionNameInput, { target: { value: 'Engine' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));

      const saveButton = screen.getByText('Create Template');
      fireEvent.click(saveButton);

      // Wait for async mutation to complete
      await waitFor(() => {
        expect(mockMutateAsync).toHaveBeenCalledWith({
          name: 'New Template',
          description: 'New description',
          interval_type: null,
          interval_value: null,
          template_data: expect.arrayContaining([
            expect.objectContaining({
              section: 'Engine',
              title: 'New item'
            })
          ])
        });
      });
    });
  });

  describe('Template Management', () => {
    it('displays existing template data', () => {
      render(
        <ChecklistTemplateEditor 
          template={mockTemplate} 
          {...defaultProps} 
        />, 
        { wrapper: TestProviders }
      );

      expect(screen.getByDisplayValue('Test Template')).toBeInTheDocument();
      const sectionHeaders2 = screen.getAllByText('Engine');
      expect(sectionHeaders2.length).toBeGreaterThan(0);
      expect(screen.getByText('2 items')).toBeInTheDocument();
    });

    it('calls onSave after successful submission', async () => {
      const onSave = vi.fn();
      const onCancel = vi.fn();

      const mockMutateAsync = vi.fn().mockResolvedValue({ id: 'new-template-1' });
      mockCreatePMTemplate.mockReturnValue({
        mutateAsync: mockMutateAsync,
        isPending: false,
        isError: false,
        error: null,
      });

      render(
        <ChecklistTemplateEditor onSave={onSave} onCancel={onCancel} />,
        { wrapper: TestProviders }
      );

      fireEvent.change(screen.getByLabelText('Template Name'), {
        target: { value: 'Test Template' },
      });

      fireEvent.click(screen.getByRole('button', { name: /add section/i }));
      const sectionNameInput = screen.getByPlaceholderText('New section name');
      fireEvent.change(sectionNameInput, { target: { value: 'Engine' } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));

      fireEvent.click(screen.getByText('Create Template'));

      await waitFor(() => {
        expect(mockMutateAsync).toHaveBeenCalled();
      });

      await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith('new-template-1');
      }, { timeout: 3000 });
    });
  });

  describe('Structure-first UX', () => {
    const largeTemplate = {
      id: 'large-template',
      name: 'Large Template',
      description: 'Many items',
      template_data: Array.from({ length: 21 }, (_, index) => ({
        id: `item-${index}`,
        title: `Item ${index + 1}`,
        description: '',
        section: index < 10 ? 'Section A' : 'Section B',
        condition: null,
        required: true,
        notes: '',
      })),
    };

    it('collapses to first section only for large templates on load', async () => {
      render(
        <ChecklistTemplateEditor template={largeTemplate} {...defaultProps} />,
        { wrapper: TestProviders }
      );

      fireEvent.click(screen.getByRole('tab', { name: /checklist items/i }));

      await waitFor(() => {
        expect(screen.getByText('Show all sections')).toBeInTheDocument();
        expect(document.getElementById('section-Section%20A')).toBeInTheDocument();
        expect(document.getElementById('section-Section%20B')).not.toBeInTheDocument();
      });
    });

    it('renders compact item rows by default', () => {
      render(
        <ChecklistTemplateEditor template={mockTemplate} {...defaultProps} />,
        { wrapper: TestProviders }
      );

      fireEvent.click(screen.getByRole('tab', { name: /checklist items/i }));

      expect(screen.getAllByLabelText('Check name').length).toBeGreaterThanOrEqual(2);
    });

    it('shows Required label and expand control for checklist items', () => {
      render(
        <ChecklistTemplateEditor template={mockTemplate} {...defaultProps} />,
        { wrapper: TestProviders }
      );

      fireEvent.click(screen.getByRole('tab', { name: /checklist items/i }));

      expect(screen.getAllByText('Required').length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /expand description for check oil/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /drag to reorder check oil/i })).toBeInTheDocument();
    });

    it('keeps description collapsed by default and toggles via chevron', () => {
      render(
        <ChecklistTemplateEditor template={mockTemplate} {...defaultProps} />,
        { wrapper: TestProviders }
      );

      fireEvent.click(screen.getByRole('tab', { name: /checklist items/i }));

      expect(screen.queryAllByPlaceholderText(/instructions for technicians/i).length).toBe(0);

      fireEvent.click(screen.getByRole('button', { name: /expand description for check oil/i }));

      expect(screen.getAllByPlaceholderText(/instructions for technicians/i).length).toBe(1);

      fireEvent.click(screen.getByRole('button', { name: /collapse description for check oil/i }));

      expect(screen.queryAllByPlaceholderText(/instructions for technicians/i).length).toBe(0);
    });

    it('adds a new item below when pressing Enter in the title field', async () => {
      render(
        <ChecklistTemplateEditor template={mockTemplate} {...defaultProps} />,
        { wrapper: TestProviders }
      );

      fireEvent.click(screen.getByRole('tab', { name: /checklist items/i }));

      const titleInput = screen.getAllByLabelText('Check name')[0];
      fireEvent.change(titleInput, { target: { value: 'Check oil updated' } });
      fireEvent.keyDown(titleInput, { key: 'Enter', code: 'Enter' });

      await waitFor(() => {
        expect(screen.getAllByLabelText('Check name')).toHaveLength(3);
      });
    });
  });

  describe('Loading States', () => {
    it('disables save button when loading', () => {
      mockCreatePMTemplate.mockReturnValue({
        mutateAsync: vi.fn(),
        isPending: true,
        isError: false,
        error: null,
      });

      render(
        <ChecklistTemplateEditor {...defaultProps} />, 
        { wrapper: TestProviders }
      );

      const saveButton = screen.getByText('Create Template');
      expect(saveButton).toBeDisabled();
    });

    it('disables cancel button when loading', () => {
      mockUpdatePMTemplate.mockReturnValue({
        mutateAsync: vi.fn(),
        isPending: true,
        isError: false,
        error: null,
      });

      render(
        <ChecklistTemplateEditor 
          template={mockTemplate} 
          {...defaultProps} 
        />, 
        { wrapper: TestProviders }
      );

      const cancelButton = screen.getByText('Cancel');
      expect(cancelButton).toBeDisabled();
    });
  });
});

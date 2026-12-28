import { describe, it, expect } from 'vitest';
import {
  getWidget,
  getAllWidgets,
  generateDefaultLayout,
  filterWidgetsForCostVisibility,
  mergeVisibleWidgetOrder,
  COST_RESTRICTED_WIDGET_IDS,
  WIDGET_REGISTRY,
  DEFAULT_WIDGET_IDS,
} from './widgetRegistry';

describe('widgetRegistry', () => {
  describe('getWidget', () => {
    it('returns a widget definition for a valid id', () => {
      const widget = getWidget('stats-grid');
      expect(widget).toBeDefined();
      expect(widget?.id).toBe('stats-grid');
      expect(widget?.title).toBe('Key Metrics');
      expect(widget?.category).toBe('overview');
    });

    it('returns undefined for an unknown id', () => {
      expect(getWidget('does-not-exist')).toBeUndefined();
    });

    it('returns correct definition for each registered widget', () => {
      for (const id of DEFAULT_WIDGET_IDS) {
        const widget = getWidget(id);
        expect(widget).toBeDefined();
        expect(widget?.id).toBe(id);
      }
    });
  });

  describe('getAllWidgets', () => {
    it('returns all registered widgets as an array', () => {
      const widgets = getAllWidgets();
      expect(widgets).toHaveLength(WIDGET_REGISTRY.size);
      expect(widgets.length).toBe(9); // 5 original + 4 Phase 2
    });

    it('each widget has required fields', () => {
      for (const widget of getAllWidgets()) {
        expect(widget.id).toBeTruthy();
        expect(widget.title).toBeTruthy();
        expect(widget.description).toBeTruthy();
        expect(widget.icon).toBeDefined();
        expect(widget.component).toBeDefined();
        expect(widget.defaultSize).toBeDefined();
        expect(widget.defaultSize.w).toBeGreaterThan(0);
        expect(widget.defaultSize.h).toBeGreaterThan(0);
        expect(widget.category).toBeTruthy();
      }
    });
  });

  describe('generateDefaultLayout', () => {
    it('generates active widgets for all default widgets', () => {
      const { activeWidgets } = generateDefaultLayout();

      expect(activeWidgets).toEqual(DEFAULT_WIDGET_IDS);
      expect(activeWidgets).toHaveLength(DEFAULT_WIDGET_IDS.length);
    });

    it('generates layout for custom widget list', () => {
      const { activeWidgets } = generateDefaultLayout(['stats-grid', 'fleet-efficiency']);

      expect(activeWidgets).toEqual(['stats-grid', 'fleet-efficiency']);
      expect(activeWidgets).toHaveLength(2);
    });

    it('filters out unknown widget IDs', () => {
      const { activeWidgets } = generateDefaultLayout(['stats-grid', 'fake-widget', 'fleet-efficiency']);

      expect(activeWidgets).toEqual(['stats-grid', 'fleet-efficiency']);
    });

    it('returns empty activeWidgets when no valid IDs provided', () => {
      const { activeWidgets } = generateDefaultLayout(['fake-1', 'fake-2']);

      expect(activeWidgets).toEqual([]);
    });
  });

  it('preserves hidden cost widgets when reordering or removing visible cards on another team', () => {
    const full = ['stats-grid', 'cost-trend', 'recent-work-orders'];
    const visible = filterWidgetsForCostVisibility(full, false);
    expect(mergeVisibleWidgetOrder(full, visible, visible)).toEqual(full);
    expect(mergeVisibleWidgetOrder(full, visible, ['recent-work-orders', 'stats-grid']))
      .toEqual(['recent-work-orders', 'cost-trend', 'stats-grid']);
    expect(mergeVisibleWidgetOrder(full, visible, [])).toEqual(['cost-trend']);
    expect(mergeVisibleWidgetOrder(full, full, visible)).toEqual(visible);
  });

  describe('filterWidgetsForCostVisibility', () => {
    it('strips cost widgets for users without cost visibility', () => {
      const filtered = filterWidgetsForCostVisibility(
        ['stats-grid', 'cost-trend', 'recent-work-orders'],
        false
      );

      expect(filtered).toEqual(['stats-grid', 'recent-work-orders']);
    });

    it('keeps cost widgets for users with cost visibility', () => {
      const ids = ['stats-grid', 'cost-trend'];
      expect(filterWidgetsForCostVisibility(ids, true)).toEqual(ids);
    });

    it('every cost-restricted id is a registered widget', () => {
      for (const id of COST_RESTRICTED_WIDGET_IDS) {
        expect(WIDGET_REGISTRY.has(id)).toBe(true);
      }
    });

    it('cost widgets are excluded from the default layout', () => {
      for (const id of COST_RESTRICTED_WIDGET_IDS) {
        expect(DEFAULT_WIDGET_IDS).not.toContain(id);
      }
    });
  });
});

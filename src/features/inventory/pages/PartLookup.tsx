import { ReceiptMatches, useReceiptMatches } from '../receiving/ReceiptMatches';
import { useIsPartsManager } from '../hooks/usePartsManagers';
import { usePermissions } from '@/hooks/usePermissions';
import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { LoadError } from '@/components/common/LoadError';
import React, { useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Search, 
  Package, 
  CheckCircle2, 
  AlertCircle, 
  Factory,
  Tag,
  RefreshCw
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useEquipmentManufacturersAndModels } from '@/features/equipment/hooks/useEquipment';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';
import { 
  getAlternatesForPartNumber, 
  getCompatiblePartsForMakeModel 
} from '@/features/inventory/services/partAlternatesService';
import type { AlternatePartResult, MakeModelCompatiblePart } from '@/features/inventory/types/inventory';
import { groupAlternatePartsByGroupId } from '@/features/inventory/utils/groupAlternateParts';
import { useDebounced } from '@/hooks/useDebounced';
import { PartLookupPartMeta } from '@/features/inventory/components/PartLookupPartMeta';

const pageTitle = DEVICE_NAVIGATION_ENABLED ? 'Parts' : 'Part Lookup';

const PartLookup: React.FC = () => {
  const navigate = useNavigate();
  const { currentOrganization } = useOrganization();
  
  // Part number lookup state
  const [partNumber, setPartNumber] = useState('');
  const debouncedPartNumber = useDebounced(partNumber.trim(), 300);
  const { data: manager = false } = useIsPartsManager(currentOrganization?.id);
  const access = usePermissions().canManageInventory(manager);
  const receiptHits = useReceiptMatches(access ? currentOrganization?.id : undefined, partNumber, undefined, true);
  const changingPart = partNumber.trim() !== debouncedPartNumber;
  
  // Make/Model lookup state
  const [manufacturer, setManufacturer] = useState('');
  const [model, setModel] = useState('');
  const debouncedManufacturer = useDebounced(manufacturer.trim(), 300);
  const debouncedModel = useDebounced(model.trim(), 300);
  
  const changingModel = manufacturer.trim() !== debouncedManufacturer || model.trim() !== debouncedModel;

  // Active tab
  const [activeTab, setActiveTab] = useState<'part-number' | 'make-model'>('part-number');
  
  // Get manufacturers/models for dropdown
  const { data: manufacturersData = [], isLoading: makesLoading, isError: makesError, refetch: retryMakes } = useEquipmentManufacturersAndModels(
    currentOrganization?.id
  );
  
  const manufacturers = useMemo(() => 
    manufacturersData.map(m => m.manufacturer),
    [manufacturersData]
  );
  
  const modelsForManufacturer = useMemo(() => {
    const mfr = manufacturersData.find(m => 
      m.manufacturer.toLowerCase() === manufacturer.toLowerCase()
    );
    return mfr?.models || [];
  }, [manufacturersData, manufacturer]);
  
  // Part number alternates query
  // Disable retries for this query since we're searching as user types
  // and failed requests (cancelled, network errors) shouldn't spam the console
  const { 
    data: alternates = [], 
    isLoading: isLoadingAlternates,
    isError: alternatesError,
    refetch: refetchAlternates
  } = useQuery({
    queryKey: ['part-alternates', currentOrganization?.id, debouncedPartNumber],
    queryFn: ({ signal }) => getAlternatesForPartNumber(
      currentOrganization!.id, 
      debouncedPartNumber,
      signal
    ),
    enabled: !!currentOrganization?.id && debouncedPartNumber.length >= 2,
    retry: false, // Don't retry - user will type more and trigger new query
    staleTime: 30 * 1000, // Cache results for 30 seconds
  });
  
  // Make/Model compatible parts query
  const { 
    data: compatibleParts = [], 
    isLoading: isLoadingCompatible,
    isError: compatibleError,
    refetch: refetchCompatible
  } = useQuery({
    queryKey: ['make-model-parts', currentOrganization?.id, debouncedManufacturer, debouncedModel],
    queryFn: () => getCompatiblePartsForMakeModel(
      currentOrganization!.id, 
      debouncedManufacturer,
      debouncedModel || undefined
    ),
    enabled: !!currentOrganization?.id && debouncedManufacturer.length > 0
  });
  
  // Group alternates by group
  const groupedAlternates = useMemo(
    () => groupAlternatePartsByGroupId(alternates),
    [alternates],
  );
  
  const handleViewItem = useCallback((itemId: string) => {
    navigate(`/dashboard/inventory/${itemId}`);
  }, [navigate]);
  
  const handleManufacturerChange = useCallback((value: string) => {
    setManufacturer(value);
    setModel(''); // Reset model when manufacturer changes
  }, []);
  
  if (!currentOrganization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <PageHeader
          title={pageTitle}
          description="Please select an organization to look up parts."
        />
      </Page>
    );
  }
  
  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <PageHeader
          title={pageTitle}
          description="Find compatible and alternate parts without needing an equipment record"
        />
        
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
          <TabsList className="grid w-full grid-cols-2 max-w-md">
            <TabsTrigger value="part-number" className="flex items-center gap-2">
              <Tag className="h-4 w-4" />
              By Part Number
            </TabsTrigger>
            <TabsTrigger value="make-model" className="flex items-center gap-2">
              <Factory className="h-4 w-4" />
              By Make/Model
            </TabsTrigger>
          </TabsList>
          
          {/* Part Number Lookup */}
          <TabsContent value="part-number" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Look Up by Part Number</CardTitle>
                <CardDescription>
                  Enter an OEM part number, aftermarket part number, or SKU to find interchangeable alternatives.
                  {access && ' Search a lot tag or serial number to open its receipt.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
                    <Input
                      placeholder="Enter part number" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                      value={partNumber}
                      onChange={(e) => setPartNumber(e.target.value)}
                      className="pl-9"
                      aria-label="Search by part number"
                    />
                  </div>
                  <Button 
                    variant="outline" 
                    size="icon"
                    onClick={() => refetchAlternates()}
                    disabled={changingPart || isLoadingAlternates || debouncedPartNumber.length < 2}
                    aria-label="Refresh part number results"
                  >
                    <RefreshCw className={`h-4 w-4 ${isLoadingAlternates ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
                {partNumber && partNumber.length < 2 && (
                  <p className="text-sm text-muted-foreground mt-2">
                    Enter at least 2 characters to search
                  </p>
                )}
              </CardContent>
            </Card>
            
            {/* Empty state guidance */}
            {!partNumber && (
              <Card className="border-dashed">
                <CardContent className="py-8 text-center">
                  <Search className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                  <p className="text-sm text-muted-foreground mb-4">
                    Search by part number to find compatible parts and alternates across your inventory.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {['600-311-3620', 'CAT-1R-0750', 'WIX 51773'].map((example) => (
                      <Button
                        key={example}
                        variant="outline"
                        size="sm"
                        className="text-xs"
                        onClick={() => setPartNumber(example)}
                      >
                        Try: {example}
                      </Button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Part Number Results */}
            {access && <ReceiptMatches result={receiptHits} />}
            {changingPart || isLoadingAlternates ? (
              <Card>
                <CardContent className="py-8">
                  <div className="flex items-center justify-center">
                    <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-muted-foreground">Searching...</span>
                  </div>
                </CardContent>
              </Card>
            ) : alternatesError ? (
              <LoadError label="part number matches" retry={refetchAlternates} />
            ) : debouncedPartNumber.length >= 2 && groupedAlternates.length === 0 && !receiptHits.data?.length ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No alternates found</h3>
                  <p className="text-muted-foreground">
                    No alternate parts were found for "{debouncedPartNumber}".
                    Try a different part number or check the spelling.
                  </p>
                </CardContent>
              </Card>
            ) : groupedAlternates.length > 0 && (
              <div className="space-y-4">
                {groupedAlternates.map(([groupId, parts]) => (
                  <AlternateGroupCard
                    key={groupId}
                    groupName={groupId === 'partial' ? 'Partial matches' : parts[0].group_name}
                    groupVerified={parts[0].group_verified}
                    groupNotes={parts[0].group_notes}
                    parts={parts}
                    onViewItem={handleViewItem}
                  />
                ))}
              </div>
            )}
          </TabsContent>
          
          {/* Make/Model Lookup */}
          <TabsContent value="make-model" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Look Up by Make/Model</CardTitle>
                <CardDescription>
                  Enter an equipment manufacturer and optional model to find compatible parts based on your shop's compatibility rules
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="flex-1">
                    <Input
                      list="part-makes" aria-label="Equipment manufacturer"
                      placeholder="Type or choose a manufacturer"
                      value={manufacturer} onChange={event => handleManufacturerChange(event.target.value)}
                    />
                    <datalist id="part-makes">
                      {manufacturers.map(make => <option key={make} value={make} />)}
                    </datalist>
                  </div>
                  <div className="flex-1">
                    <Input
                      list="part-models" aria-label="Equipment model"
                      placeholder="Any model" disabled={!manufacturer.trim()}
                      value={model} onChange={event => setModel(event.target.value)}
                    />
                    <datalist id="part-models">
                      {modelsForManufacturer.map(value => <option key={value} value={value} />)}
                    </datalist>
                  </div>
                  <Button 
                    variant="outline" 
                    size="icon"
                    onClick={() => refetchCompatible()}
                    disabled={changingModel || isLoadingCompatible || !debouncedManufacturer}
                    aria-label="Refresh make and model results"
                  >
                    <RefreshCw className={`h-4 w-4 ${isLoadingCompatible ? 'animate-spin' : ''}`} />
                  </Button>
                </div>
                {makesError && <LoadError label="manufacturers" retry={retryMakes} />}
                {makesLoading && <p role="status">Loading manufacturers…</p>}
                {!makesError && !makesLoading && manufacturers.length === 0 && (
                  <p className="text-sm text-muted-foreground mt-2">
                    Type a manufacturer to search even if your shop has no machines yet.
                  </p>
                )}
              </CardContent>
            </Card>
            
            {/* Make/Model Results */}
            {changingModel || isLoadingCompatible ? (
              <Card>
                <CardContent className="py-8">
                  <div className="flex items-center justify-center">
                    <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-muted-foreground">Searching...</span>
                  </div>
                </CardContent>
              </Card>
            ) : compatibleError ? (
              <LoadError label="compatible parts" retry={refetchCompatible} />
            ) : debouncedManufacturer.length > 0 && compatibleParts.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <Package className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No compatible parts found</h3>
                  <p className="text-muted-foreground">
                    No parts have compatibility rules matching {debouncedManufacturer}
                    {debouncedModel ? ` ${debouncedModel}` : ''}.
                  </p>
                </CardContent>
              </Card>
            ) : compatibleParts.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    Compatible Parts
                    <Badge variant="secondary">{compatibleParts.length}</Badge>
                  </CardTitle>
                  <CardDescription>
                    Parts compatible with {manufacturer} {model || '(any model)'}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {compatibleParts.map((part) => (
                      <CompatiblePartRow
                        key={part.inventory_item_id}
                        part={part}
                        onViewItem={handleViewItem}
                      />
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
};

// ============================================
// Sub-components
// ============================================

interface AlternateGroupCardProps {
  groupName: string;
  groupVerified: boolean;
  groupNotes: string | null;
  parts: AlternatePartResult[];
  onViewItem: (itemId: string) => void;
}

const AlternateGroupCard: React.FC<AlternateGroupCardProps> = ({
  groupName,
  groupVerified,
  groupNotes,
  parts,
  onViewItem
}) => {
  const exact = parts.some(p => p.is_matching_input);
  const inventoryParts = parts.filter(p => p.inventory_item_id);
  const inStockParts = new Set(inventoryParts.filter(p => p.is_in_stock).map(p => p.inventory_item_id));
  
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 break-words text-lg">
              {groupName}
              {!exact && parts[0].group_id && <Badge variant="outline">Partial match · verify the full number</Badge>}
              {!groupVerified && parts[0].group_id && <Badge variant="outline">Unverified</Badge>}
              {groupVerified && (
                <Badge variant="default" className="bg-success">
                  <CheckCircle2 className="h-3 w-3 mr-1" />
                  Verified
                </Badge>
              )}
            </CardTitle>
            {groupNotes && (
              <CardDescription className="mt-1">{groupNotes}</CardDescription>
            )}
          </div>
          <div className="text-sm text-muted-foreground sm:shrink-0 sm:text-right">
            <div>{inventoryParts.length} in inventory</div>
            <div className={inStockParts.size > 0 ? 'text-success font-medium' : ''}>
              {inStockParts.size} stocked {inStockParts.size === 1 ? 'SKU' : 'SKUs'} with available units
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {parts.map((part, idx) => (
            <div
              key={idx}
              className={`flex flex-col gap-2 break-words p-3 sm:flex-row sm:items-center sm:justify-between border-l-2 ${
                part.is_matching_input 
                  ? 'border-primary bg-primary/5' 
                  : 'border-transparent hover:bg-muted/50'
              } ${part.inventory_item_id ? 'cursor-pointer' : ''}`}
              onClick={() => part.inventory_item_id && onViewItem(part.inventory_item_id)}
              onKeyDown={(e) => {
                if (!part.inventory_item_id) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onViewItem(part.inventory_item_id);
                }
              }}
              role={part.inventory_item_id ? 'button' : undefined}
              tabIndex={part.inventory_item_id ? 0 : undefined}
              aria-label={part.inventory_item_id ? `Open inventory item ${part.inventory_name ?? part.identifier_value}` : undefined}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {part.inventory_name ? (
                    <span className="font-medium">{part.inventory_name}</span>
                  ) : (
                    <span className="text-muted-foreground">
                      {part.identifier_manufacturer && `${part.identifier_manufacturer} `}
                      {part.identifier_value}
                    </span>
                  )}
                  
                  {part.is_matching_input && (
                    <Badge variant="outline" className="text-xs">
                      Searched
                    </Badge>
                  )}
                  
                  {!exact && <Badge variant="outline">Partial match</Badge>}
                  {exact && !part.is_matching_input && part.inventory_item_id && (
                    <Badge variant="outline">{groupVerified ? 'Verified alternate' : 'Possible alternate · pending review'}</Badge>
                  )}
                  {part.is_primary && part.group_id && (
                    <Badge variant="secondary" className="text-xs">
                      Primary
                    </Badge>
                  )}
                  
                  {part.identifier_type && (
                    <Badge variant="outline" className="text-xs uppercase">
                      {part.identifier_type}
                    </Badge>
                  )}
                </div>
                
                {part.inventory_item_id && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mt-1">
                    {part.inventory_sku && (
                      <span className="w-full sm:w-auto">SKU: {part.inventory_sku}</span>
                    )}
                    <PartLookupPartMeta
                      location={part.location}
                      defaultUnitCost={part.default_unit_cost}
                    />
                  </div>
                )}
              </div>
              
              <div className="flex items-center justify-between gap-3 sm:ml-4">
                {part.inventory_item_id && (
                  <>
                    <div className="sm:text-right">
                      <div className={`font-semibold ${
                        part.is_low_stock 
                          ? 'text-destructive' 
                          : part.is_in_stock 
                            ? 'text-success' 
                            : 'text-muted-foreground'
                      }`}>
                        {part.availableUnits ?? part.quantity_on_hand} available · {part.quantity_on_hand} on hand
                      </div>
                      {part.is_low_stock && (
                        <div className="text-xs text-destructive flex items-center gap-1">
                          <AlertCircle className="h-3 w-3" />
                          Low stock
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};

interface CompatiblePartRowProps {
  part: MakeModelCompatiblePart;
  onViewItem: (itemId: string) => void;
}

const CompatiblePartRow: React.FC<CompatiblePartRowProps> = ({ part, onViewItem }) => {
  return (
    <div
      className="flex flex-col gap-2 break-words sm:flex-row sm:items-center sm:justify-between px-2 py-3 border-b last:border-b-0 hover:bg-muted/50 cursor-pointer"
      onClick={() => onViewItem(part.inventory_item_id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onViewItem(part.inventory_item_id);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open inventory item ${part.name}`}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">{part.name}</span>
          
          {part.is_verified && (
            <Badge variant="default" className="bg-success text-xs">
              <CheckCircle2 className="h-3 w-3 mr-1" />
              Verified
            </Badge>
          )}
          
          <Badge variant="outline" className="text-xs capitalize">
            {part.rule_match_type === 'any' ? 'Any model' : part.rule_match_type}
          </Badge>
        </div>
        
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mt-1">
          {part.sku && (
            <span className="w-full sm:w-auto">SKU: {part.sku}</span>
          )}
          <PartLookupPartMeta location={part.location} defaultUnitCost={part.default_unit_cost} />
        </div>
      </div>
      
      <div className="flex items-center justify-between gap-3 sm:ml-4">
        <div className="sm:text-right">
          <div className={`font-semibold ${
            part.low_stock_threshold > 0 && part.quantity_on_hand <= part.low_stock_threshold
              ? 'text-destructive' 
              : part.is_in_stock 
                ? 'text-success' 
                : 'text-muted-foreground'
          }`}>
            {part.availableUnits ?? part.quantity_on_hand} available · {part.quantity_on_hand} on hand
          </div>
          {part.low_stock_threshold > 0 && part.quantity_on_hand <= part.low_stock_threshold && (
            <div className="text-xs text-destructive flex items-center gap-1">
              <AlertCircle className="h-3 w-3" />
              Low stock
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default PartLookup;

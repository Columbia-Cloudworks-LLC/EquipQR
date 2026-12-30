import React from 'react';
import { ScatterChart, Scatter, XAxis, YAxis, ZAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import type { ScatterPointItem } from 'recharts';
import { TrendingUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { LoadError } from '@/components/common/LoadError';
import EmptyState from '@/components/ui/empty-state';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useTeamBasedEquipment, useTeamFleetEfficiency } from '@/features/teams/hooks/useTeamBasedDashboard';
import { useIsMobile } from '@/hooks/use-mobile';
import { jitterPoints, type JitteredPoint } from '@/features/dashboard/utils/jitterPoints';
import { ScatterPointShape } from '@/features/dashboard/components/ClusterBadge';

const tooltipContainerClasses =
  'rounded-md border border-border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md';

const FleetEfficiencyScatterPlotCard: React.FC = () => {
  const { currentOrganization } = useOrganization();
  const organizationId = currentOrganization?.id;
  const { data, isLoading, isError, isPaused, refetch } = useTeamFleetEfficiency(organizationId);
  const equipment = useTeamBasedEquipment(organizationId);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedTeam, setSelectedTeam] = React.useState<JitteredPoint | null>(null);
  const [menuPosition, setMenuPosition] = React.useState<{ x: number; y: number } | null>(null);

  // The RPC counts released machines. Match the current fleet used by the dashboard and equipment list.
  const jitteredData = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const { team_id } of equipment.data ?? []) {
      if (team_id) counts.set(team_id, (counts.get(team_id) ?? 0) + 1);
    }
    return jitterPoints((data ?? []).flatMap(point => {
      const equipmentCount = counts.get(point.teamId);
      return equipmentCount ? [{ ...point, equipmentCount }] : [];
    }));
  }, [data, equipment.data]);

  if (!currentOrganization) {
    return null;
  }

  if ((isPaused && !data) || (equipment.isPaused && !equipment.data)) {
    return <p role="status">Reconnect to load fleet efficiency.</p>;
  }

  const resetSelection = () => {
    setSelectedTeam(null);
    setMenuPosition(null);
  };

  const handleMenuOpenChange = (nextOpen: boolean) => {
    setMenuOpen(nextOpen);
    if (!nextOpen) {
      resetSelection();
    }
  };

  const handleSheetOpenChange = (nextOpen: boolean) => {
    setSheetOpen(nextOpen);
    if (!nextOpen) {
      resetSelection();
    }
  };

  const handleTeamSelect = (point: JitteredPoint, event?: React.MouseEvent<SVGCircleElement>) => {
    setSelectedTeam(point);
    if (isMobile) {
      setSheetOpen(true);
      return;
    }
    const bounds = containerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setMenuPosition(event
      ? { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      : { x: bounds.width / 2, y: bounds.height / 2 });
    setMenuOpen(true);
  };

  const handleNavigate = (target: 'equipment' | 'work-orders') => {
    if (!selectedTeam) return;
    const basePath = target === 'equipment' ? '/dashboard/equipment' : '/dashboard/work-orders';
    const teamId = selectedTeam.teamId;
    setMenuOpen(false);
    setSheetOpen(false);
    resetSelection();
    const params = new URLSearchParams({ team: teamId });
    if (target === 'work-orders') params.set('status', 'active');
    navigate(basePath + '?' + params.toString());
  };

  const zRange: [number, number] = [40, 120];

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" id="fleet-efficiency-heading" className="flex items-center gap-2 text-base">
          <TrendingUp className="h-4 w-4" />
          Fleet Efficiency
        </CardTitle>
        <CardDescription>
          Team equipment count versus active work orders
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isError || equipment.isError ? (
          <LoadError label="fleet efficiency" retry={() => {
            if (isError) void refetch();
            if (equipment.isError) void equipment.refetch();
          }} />
        ) : isLoading || equipment.isLoading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-12 bg-muted animate-pulse rounded-lg" />
            ))}
          </div>
        ) : jitteredData.length > 0 ? (
          <div className="h-96 relative" ref={containerRef} role="group" aria-label={`Fleet efficiency scatter plot showing ${jitteredData.length} teams. X-axis: total equipment count, Y-axis: active work orders.`}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
                <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="equipmentCount"
                  name="Total Equipment"
                  allowDecimals={false}
                  stroke="hsl(var(--muted-foreground))"
                  tick={{ fill: 'hsl(var(--muted-foreground))' }}
                  label={{ value: 'Equipment Count', position: 'insideBottom', offset: -5, style: { fill: 'hsl(var(--muted-foreground))', fontSize: 12 } }}
                />
                <YAxis
                  type="number"
                  dataKey="activeWorkOrdersCount"
                  name="Active Work Orders"
                  allowDecimals={false}
                  stroke="hsl(var(--muted-foreground))"
                  tick={{ fill: 'hsl(var(--muted-foreground))' }}
                  label={{ value: 'Active Work Orders', angle: -90, position: 'insideLeft', offset: 10, style: { fill: 'hsl(var(--muted-foreground))', fontSize: 12 } }}
                />
                <ZAxis
                  type="number"
                  dataKey="equipmentCount"
                  range={zRange}
                  name="Fleet Size"
                />
                <Tooltip
                  cursor={{ stroke: 'hsl(var(--border))' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) {
                      return null;
                    }
                    const point = payload[0]?.payload as JitteredPoint;

                    if (point.clusterSize >= 3) {
                      return (
                        <div className={tooltipContainerClasses}>
                          <div className="font-medium">
                            {point.clusterSize} teams at this point
                          </div>
                          <div className="text-muted-foreground">
                            Click to see all teams
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div className={tooltipContainerClasses}>
                        <div className="font-medium">{point.teamName}</div>
                        <div className="text-muted-foreground">
                          Equipment: {point.equipmentCount}
                        </div>
                        <div className="text-muted-foreground">
                          Active work orders: {point.activeWorkOrdersCount}
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={jitteredData}
                  activeShape={false}
                  fill="hsl(var(--primary))"
                  stroke="hsl(var(--primary))"
                  shape={({ cx, cy, payload }: ScatterPointItem) => (
                    <ScatterPointShape
                      cx={cx}
                      cy={cy}
                      payload={payload}
                      allPoints={jitteredData}
                      onTeamSelect={handleTeamSelect}
                    />
                  )}
                />
              </ScatterChart>
            </ResponsiveContainer>
            {!isMobile && menuPosition && selectedTeam && (
              <DropdownMenu open={menuOpen} onOpenChange={handleMenuOpenChange}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 opacity-0"
                    style={{ left: menuPosition.x, top: menuPosition.y }}
                    tabIndex={-1}
                    aria-hidden
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="right" sideOffset={8}>
                  <DropdownMenuLabel>{selectedTeam.teamName}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => handleNavigate('equipment')}>
                    View equipment
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => handleNavigate('work-orders')}>
                    View active work orders
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {isMobile && selectedTeam && (
              <Sheet open={sheetOpen} onOpenChange={handleSheetOpenChange}>
                <SheetContent side="bottom" className="pb-8">
                  <SheetHeader className="text-left">
                    <SheetTitle>{selectedTeam.teamName}</SheetTitle>
                    <SheetDescription>
                      Team equipment count versus active work orders
                    </SheetDescription>
                  </SheetHeader>
                  <div className="mt-4 space-y-2 text-sm text-foreground">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Equipment</span>
                      <span className="font-medium">{selectedTeam.equipmentCount}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Active work orders</span>
                      <span className="font-medium">{selectedTeam.activeWorkOrdersCount}</span>
                    </div>
                  </div>
                  <SheetFooter className="mt-6 gap-2">
                    <Button variant="outline" onClick={() => handleNavigate('equipment')}>
                      View equipment
                    </Button>
                    <Button onClick={() => handleNavigate('work-orders')}>
                      View active work orders
                    </Button>
                  </SheetFooter>
                </SheetContent>
              </Sheet>
            )}
          </div>
        ) : (
          <EmptyState
            icon={TrendingUp}
            title="No fleet efficiency data"
            description="Teams with equipment will appear here once they have assigned assets."
            className="py-8"
          />
        )}
      </CardContent>
    </Card>
  );
};

export default FleetEfficiencyScatterPlotCard;

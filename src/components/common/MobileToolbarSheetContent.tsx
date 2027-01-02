import * as React from 'react';
import { Button } from '@/components/ui/button';
import { SheetClose, SheetContent } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export type MobileToolbarSheetContentProps = React.ComponentPropsWithoutRef<
  typeof SheetContent
>;

/**
 * Right-side list toolbar drawer that stops above the mobile bottom nav so
 * users can still switch sections without losing their place.
 */
export const MobileToolbarSheetContent = React.forwardRef<
  React.ComponentRef<typeof SheetContent>,
  MobileToolbarSheetContentProps
>(({ className, children, ...props }, ref) => (
  <SheetContent
    ref={ref}
    side="right"
    reserveMobileBottomNav
    className={cn('flex w-full flex-col overflow-hidden p-0 sm:max-w-sm', className)}
    {...props}
  >
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">
      {children}
    </div>
    <div className="shrink-0 border-t bg-background px-6 py-3">
      <SheetClose asChild>
        <Button type="button" className="min-h-11 w-full">Done</Button>
      </SheetClose>
    </div>
  </SheetContent>
));
MobileToolbarSheetContent.displayName = 'MobileToolbarSheetContent';

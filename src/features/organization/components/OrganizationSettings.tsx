import React, { useState, useMemo, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { Save, Settings, Loader2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { SessionOrganization } from '@/contexts/SessionContext';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useSession } from '@/hooks/useSession';
import {
  updateOrganization,
  uploadOrganizationLogo,
  deleteOrganizationLogo,
} from '@/features/organization/services/organizationService';
import type { OrganizationUpdatePayload } from '@/features/organization/types/organization';
import { organizationFormSchema, OrganizationFormData } from './organizationSettingsSchema';
import { DangerZoneSection } from './DangerZoneSection';
import { useSettingsDraft } from '@/components/settings/useSettingsDraft';
import type { OrganizationSection } from '@/components/settings/settingsRoutes';
import { resolveSidebarColor, sidebarColors } from '@/lib/sidebarColor';
import { LoadError } from '@/components/common/LoadError';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { OrganizationInventoryDefaultLocationSection } from './OrganizationInventoryDefaultLocationSection';
import { useOrganizationMembersQuery } from '@/features/organization/hooks/useOrganizationMembers';
import SingleImageUpload from '@/components/common/SingleImageUpload';

interface OrganizationSettingsProps {
  organization: SessionOrganization;
  section: Exclude<OrganizationSection, '' | '#support' | '#data'>;
  currentUserRole: 'owner' | 'admin' | 'member';
}

export const OrganizationSettings: React.FC<OrganizationSettingsProps> = ({
  organization,
  currentUserRole,
  section,
}) => {
  const [isUpdating, setIsUpdating] = useState(false);
  const [currentLogo, setCurrentLogo] = useState<string | null>(organization.logo || null);
  const privacyEnabled = organization.scanLocationCollectionEnabled ?? false;
  const [proposed, setProposed] = useState<boolean | null>(null);
  const [isTogglingPrivacy, setIsTogglingPrivacy] = useState(false);
  const queryClient = useQueryClient();
  const { refetch } = useOrganization();
  const { refreshSession } = useSession();

  const roster = useOrganizationMembersQuery(
    section === '#ownership' && currentUserRole === 'owner' ? organization.id : '',
  );

  const admins = useMemo(() => {
    return (roster.data ?? [])
      .filter(m => m.role === 'admin' && m.status === 'active')
      .map(m => ({
        id: m.id,
        userId: m.userId,
        name: m.name,
        email: m.email,
      }));
  }, [roster.data]);

  const form = useForm<OrganizationFormData>({
    resolver: zodResolver(organizationFormSchema),
    defaultValues: {
      name: organization.name,
      backgroundColor: section === '#color' && organization.backgroundColor &&
        !/^#(?:fff|ffffff)$/i.test(organization.backgroundColor.trim()) ? organization.backgroundColor : '',
      scan_location_collection_enabled: organization.scanLocationCollectionEnabled ?? false,
    },
  });

  useSettingsDraft(form.formState.isDirty);
  const onSubmit = async (data: OrganizationFormData) => {
    if (currentUserRole !== 'owner' && currentUserRole !== 'admin') {
      toast.error('You do not have permission to update organization settings');
      return;
    }

    try {
      setIsUpdating(true);

      const updatePayload: OrganizationUpdatePayload =
        section === '#color' ? { background_color: data.backgroundColor || null } : { name: data.name };

      const success = await updateOrganization(organization.id, updatePayload);

      if (!success) {
        throw new Error('Failed to update organization');
      }

      await invalidateOrgCache();

      toast.success('Organization settings updated');
      form.reset(data);
    } catch (error) {
      console.error('Error updating organization:', error);
      toast.error('Failed to update organization settings');
    } finally {
      setIsUpdating(false);
    }
  };

  const invalidateOrgCache = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['organizations'] });
    await queryClient.invalidateQueries({ queryKey: ['organization', organization.id] });
    await queryClient.invalidateQueries({ queryKey: ['simple-organizations'] });
    await refreshSession(true);
    await refetch();
  }, [queryClient, organization.id, refetch, refreshSession]);

  const handlePrivacyToggle = useCallback(
    async (checked: boolean) => {
      setIsTogglingPrivacy(true);
      try {
        const success = await updateOrganization(organization.id, {
          scan_location_collection_enabled: checked,
        });
        if (!success) throw new Error('Update failed');
        await invalidateOrgCache();
        toast.success(checked ? 'Location collection enabled' : 'Location collection disabled');
      } catch {
        toast.error('Failed to update privacy setting');
      } finally {
        setIsTogglingPrivacy(false);
      }
    },
    [organization.id, invalidateOrgCache],
  );

  const canEdit =
    !organization.isSupportAccess && (currentUserRole === 'owner' || currentUserRole === 'admin');

  if (!canEdit) {
    return (
      <div className="rounded-lg border p-6">
        <div className="flex items-center gap-2 mb-2">
          <Settings className="h-5 w-5 text-muted-foreground" />
          <h2 className="text-sm font-semibold">Organization Settings</h2>
        </div>
        <p className="text-sm text-muted-foreground">Contact an admin to update organization settings.</p>
      </div>
    );
  }

  const backgroundColorValue = resolveSidebarColor(null, form.watch('backgroundColor'));

  const handleLogoUpload = async (file: File) => {
    const publicUrl = await uploadOrganizationLogo(organization.id, file);
    setCurrentLogo(publicUrl);
    await invalidateOrgCache();
  };

  const handleLogoDelete = async () => {
    if (!currentLogo) return;
    await deleteOrganizationLogo(organization.id, currentLogo);
    setCurrentLogo(null);
    await invalidateOrgCache();
  };

  return (
    <div className="divide-y">
      {(section === '#edit' || section === '#color') && (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-4">
                <div className="pt-0.5">
                  <h2 className="text-sm font-semibold">
                    {section === '#edit' ? 'Shop identity' : 'Organization default'}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    {section === '#edit'
                      ? 'Logo changes take effect immediately.'
                      : 'Each member can choose a personal override.'}
                  </p>
                </div>
                <div className="md:col-span-2 space-y-5">
                  {section === '#edit' ? (
                    <>
                      <FormField
                        control={form.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-sm font-medium">Organization Name</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                disabled={isUpdating}
                                placeholder="Enter organization name"
                                className="w-full max-w-md"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <SingleImageUpload
                        currentImageUrl={currentLogo}
                        onUpload={handleLogoUpload}
                        onDelete={handleLogoDelete}
                        maxSizeMB={5}
                        disabled={isUpdating}
                        label="Organization Logo"
                        helpText="Appears in emails and the sidebar."
                        variant="compact"
                      />
                    </>
                  ) : (
                    <FormField
                      control={form.control}
                      name="backgroundColor"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-sm font-medium">Default sidebar color</FormLabel>
                          <FormControl>
                            <div className="flex flex-wrap items-center gap-2 max-w-md">
                              <div
                                className="w-9 h-9 rounded border border-input shrink-0"
                                style={{ backgroundColor: backgroundColorValue }}
                              />
                              <Input
                                {...field}
                                disabled={isUpdating}
                                placeholder={sidebarColors[0].hex}
                                type="text"
                                className="w-full min-w-0 flex-1 sm:w-32 font-mono text-sm"
                              />
                              <input
                                type="color"
                                value={backgroundColorValue}
                                onChange={e => field.onChange(e.target.value.toLowerCase() === '#ffffff' ? '' : e.target.value)}
                                disabled={isUpdating}
                                className="w-9 h-9 rounded border border-input cursor-pointer disabled:cursor-not-allowed shrink-0 p-0.5"
                                aria-label="Pick a sidebar color"
                              />
                            </div>
                          </FormControl>
                          <div className="flex flex-wrap gap-2">
                            {sidebarColors.map(color => (
                              <button
                                key={color.id}
                                type="button"
                                aria-label={color.name}
                                title={color.name}
                                aria-pressed={field.value?.toUpperCase() === color.hex}
                                className="size-9 rounded-md border aria-pressed:ring-2 aria-pressed:ring-offset-2 aria-pressed:ring-offset-card"
                                style={{ backgroundColor: color.hex }}
                                onClick={() => field.onChange(color.hex)}
                                disabled={isUpdating}
                              />
                            ))}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isUpdating}
                              onClick={() => field.onChange('')}
                            >
                              Use default
                            </Button>
                          </div>
                          <FormMessage />
                          <p className="text-xs text-muted-foreground">
                            Choose a color for the sidebar header and active menu item. Members can override
                            it in Personalization. Use default restores yellow. Entering white also restores yellow.
                          </p>
                        </FormItem>
                      )}
                    />
                  )}

                  <div className="border-t pt-4 flex justify-stretch sm:justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isUpdating || !form.formState.isDirty}
                      className="w-full sm:w-auto"
                    >
                      {isUpdating ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="mr-2 h-4 w-4" />
                      )}
                      {isUpdating ? 'Saving...' : 'Save Changes'}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </form>
        </Form>
      )}

      {section === '#gps' && (
        <div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-4">
            <div className="pt-0.5">
              <h2 className="text-sm font-semibold">Privacy &amp; Location</h2>
              <p className="text-xs text-muted-foreground mt-1">Control location data collection</p>
            </div>
            <div className="md:col-span-2">
              <div className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <Label className="text-sm font-medium leading-none">QR Scan Location Collection</Label>
                  <p className="text-xs text-muted-foreground">
                    Fleet Map can use locations from future scans only when the person and their device allow
                    it.
                  </p>
                </div>
                <div className="flex items-center gap-2 self-start sm:self-center">
                  {isTogglingPrivacy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  <Switch
                    checked={privacyEnabled}
                    onCheckedChange={setProposed}
                    disabled={isTogglingPrivacy}
                    aria-label="Toggle QR scan location collection"
                  />
                </div>
              </div>
            </div>
          </div>
          <AlertDialog
            open={proposed !== null}
            onOpenChange={open => {
              if (!open) setProposed(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {proposed ? 'Enable' : 'Disable'} scan locations for {organization.name}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {proposed
                    ? 'Off → On. People can still block GPS collection in Personal privacy or on their device.'
                    : 'On → Off. New scans will no longer collect GPS locations.'}{' '}
                  Existing records stay unchanged.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    if (proposed !== null) void handlePrivacyToggle(proposed);
                  }}
                >
                  Confirm change
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {section === '#inventory' && (
        <OrganizationInventoryDefaultLocationSection
          organization={organization}
          onSaved={invalidateOrgCache}
        />
      )}
      {(section === '#ownership' || section === '#access') && (
        section === '#ownership' && (roster.isError || roster.isPaused) ? (
          <LoadError label="eligible administrators" retry={roster.refetch} />
        ) : section === '#ownership' && roster.isPending ? (
          <p role="status">Loading eligible administrators…</p>
        ) : (
          <DangerZoneSection organization={organization} currentUserRole={currentUserRole} admins={admins} />
        )
      )}
    </div>
  );
};

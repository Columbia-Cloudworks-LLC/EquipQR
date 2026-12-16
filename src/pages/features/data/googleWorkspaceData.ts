import { Users, RefreshCw, Shield } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Your team signs in with Google',
  benefitsDescription:
    'Choose which people from your Google Workspace domain can sign in to EquipQR.',
  stepsTitle: 'Set up directory access',
  stepsDescription: 'Connect Workspace, sync the directory, import the people who should have access.',
  showcaseTitle: 'Google Workspace',
  showcaseDescription:
    'Connect the domain, sync the directory, and pick who joins the org.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Connect Google Workspace',
  ctaDescription:
    'Create a free account, connect Workspace, and import the first members.',
  ctaPrimaryText: 'Connect Google Workspace',
};

export const benefits: Benefit[] = [
  {
    icon: RefreshCw,
    title: 'Sync the directory',
    description:
      'Connect your domain and refresh the directory when the roster changes.',
  },
  {
    icon: Users,
    title: 'Import members',
    description:
      'Select people individually or in bulk and assign their roles. Invitations stay pending until each person signs in.',
  },
  {
    icon: Shield,
    title: 'Sign in with Google',
    description:
      'Members use their existing Workspace accounts.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Connect Google Workspace',
    description:
      'In Organization Settings → Integrations, connect your Google Workspace. Authorize EquipQR to access your organization\'s directory. Your domain is linked to your EquipQR org.',
  },
  {
    number: 2,
    title: 'Sync Directory',
    description:
      'Sync users from your Google directory. The list populates with everyone in your Workspace. Re-sync anytime to reflect new hires or departures.',
  },
  {
    number: 3,
    title: 'Import Members',
    description:
      'Open "Import from Google Workspace" and select which users to add. Assign roles (admin, member, viewer). Selected users show as pending until they sign in with Google.',
  },
  {
    number: 4,
    title: 'Sign In & Access',
    description:
      'Invited users sign in with their Google account. Once authenticated, they\'re added to the organization and can access EquipQR based on their role. No manual invite emails required.',
  },
];

export const showcases: ImageScreenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('google-workspace-settings-2026-04.webp'),
    imageAlt: 'Organization Settings showing Google Workspace integration with connected domain',
    title: 'Connect & Sync Directory',
    description:
      'Connect your Google Workspace in Organization Settings. After authorization, sync your directory to load users. View connected domain and use "Sync Directory" to refresh the list.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('team-detail-2026-04.webp'),
    imageAlt: 'Team member list showing Google Workspace members imported into EquipQR with assigned roles',
    title: 'Import from Google Workspace',
    description:
      'Select users from your synced directory to add as organization members. Choose roles, then confirm. Imported members appear in the team roster and can sign in immediately with their Google account.',
  },
];

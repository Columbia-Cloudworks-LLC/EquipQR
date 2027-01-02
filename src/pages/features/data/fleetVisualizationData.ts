import { MapPin, Route, Warehouse } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Last confirmed location on a map',
  benefitsDescription:
    'Use the last recorded location to group nearby repairs. The map works without GPS hardware.',
  stepsTitle: 'Plan a service route',
  stepsDescription: 'Set a location on the machine, open the map, plan the next route.',
  showcaseTitle: 'Fleet map',
  showcaseDescription:
    'Select a team to see its machines. Each marker shows the last position the shop recorded.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Open the fleet map',
  ctaDescription:
    'Create a free account, add locations to your equipment, and open the map.',
};

export const benefits: Benefit[] = [
  {
    icon: MapPin,
    title: 'Locate a unit',
    description:
      'Select a team, then narrow the markers by location source. Open a marker to identify the machine.',
  },
  {
    icon: Route,
    title: 'Group nearby jobs',
    description:
      'Check the work order list for machines due for service. Use their map positions to plan stops near each other.',
  },
  {
    icon: Warehouse,
    title: 'Find the shop',
    description:
      'Look for the team headquarters marker to see how far a machine is from the shop.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Set Equipment Locations',
    description:
      'Set the last confirmed location for each piece of equipment. Address, job site, or coordinates. Update it when assets move so the map reflects where they were last seen.',
  },
  {
    number: 2,
    title: 'View the Fleet Map',
    description:
      'Choose a team in Fleet Map. Use the location source filter to see, for example, which positions came from a scan.',
  },
  {
    number: 3,
    title: 'Match machines to open jobs',
    description:
      'Check the work order list for the machines at the site. Open each equipment record to review its service dates.',
  },
  {
    number: 4,
    title: 'Confirm the next stop',
    description:
      'Confirm that the machine is still on site before sending a technician. The map shows the last recorded position.',
  },
];

export const showcases: ImageScreenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('fleet-map-2026-04.webp'),
    imageAlt:
      'Fleet map showing equipment markers across the United States with location panel and filter controls',
    title: 'Equipment at Their Last Confirmed Locations',
    description:
      'Use the side panel to find a machine and locate its marker. Filter by team or location source to narrow the view.',
  },
];

import { Map, MapPin, Route, BarChart2 } from 'lucide-react';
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
    'Every piece of equipment with a stored location appears as a marker. Use the address or site name already on the record.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Open the fleet map',
  ctaDescription:
    'Create a free account, add locations to your equipment, and open the map.',
  ctaPrimaryText: 'Open the fleet map',
};

export const benefits: Benefit[] = [
  {
    icon: MapPin,
    title: 'Locate a unit',
    description:
      'Set an address, site name, or coordinates. Filter markers by crew, status, or equipment type and select a machine for details.',
  },
  {
    icon: Route,
    title: 'Group nearby jobs',
    description:
      'Check open work orders and upcoming PMs before dispatching a technician to a site.',
  },
  {
    icon: BarChart2,
    title: 'Compare sites',
    description:
      'Review utilization alongside locations to see where machines sit idle and where demand is highest.',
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
      'Open the Fleet Map to see all equipment with locations on an interactive map. Pan, zoom, and filter by team, status, or type. Click markers to open equipment details.',
  },
  {
    number: 3,
    title: 'Plan Routes & Dispatch',
    description:
      'Use the map to identify equipment with due PMs or open work orders. Group by location to plan technician routes and reduce travel time.',
  },
  {
    number: 4,
    title: 'Analyze by Geography',
    description:
      'Combine map view with fleet efficiency and utilization. Spot patterns by region, move assets, and put maintenance capacity where demand is.',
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
      'The fleet map plots all equipment that has a stored location. Address, site name, or coordinates. The side panel lists each machine with its team, location, and quick-access links. Filter by team or status to focus your view.',
  },
];

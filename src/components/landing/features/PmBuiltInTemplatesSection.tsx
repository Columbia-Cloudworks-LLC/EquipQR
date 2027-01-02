import { FeatureSection } from '@/components/landing/features/FeatureSection';
import type { LucideIcon } from 'lucide-react';

export interface BuiltInTemplate {
  name: string;
  items: number;
  sections: number;
  description: string;
  icon: LucideIcon;
}

interface PmBuiltInTemplatesSectionProps {
  templates: BuiltInTemplate[];
}

export const PmBuiltInTemplatesSection = ({ templates }: PmBuiltInTemplatesSectionProps) => (
  <FeatureSection
    title="Built-in templates"
    description="Assign a checklist as supplied or clone it to change inspection items."
  >
    <table className="w-full text-left">
      <thead>
        <tr className="border-b text-sm text-muted-foreground">
          <th scope="col" className="py-3">Template</th>
          <th scope="col" className="pl-3 text-right">Items</th>
          <th scope="col" className="pl-3 text-right">Sections</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {templates.map((template) => (
          <tr key={template.name} className="align-top">
            <th scope="row" className="py-4 font-normal">
              <span className="flex items-center gap-2 font-semibold">
                <template.icon className="hidden h-5 w-5 text-primary sm:block" aria-hidden />
                {template.name}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">{template.description}</span>
            </th>
            <td className="py-4 pl-3 text-right tabular-nums">{template.items}</td>
            <td className="py-4 pl-3 text-right tabular-nums">{template.sections}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </FeatureSection>
);

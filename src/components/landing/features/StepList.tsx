import type { Step } from '@/pages/features/data/featurePageTypes';

export const StepList = ({ steps }: { steps: Step[] }) => (
  <ol className="list-decimal space-y-6 pl-7 marker:font-bold marker:text-primary">
    {steps.map((step) => (
      <li key={step.number} value={step.number} className="pl-2">
        <h3 className="mb-1 text-xl font-semibold text-foreground">{step.title}</h3>
        <p className="leading-relaxed text-muted-foreground">{step.description}</p>
      </li>
    ))}
  </ol>
);

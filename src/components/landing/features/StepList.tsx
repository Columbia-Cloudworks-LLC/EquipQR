import type { Step } from '@/pages/features/data/featurePageTypes';

export const StepList = ({ steps }: { steps: Step[] }) => (
  <ol id="steps" className="feature-steps">
    {steps.map((step) => (
      <li key={step.number} value={step.number}>
        <span aria-hidden>{String(step.number).padStart(2, '0')}</span>
        <div>
          <h3 className="mb-1 text-xl font-semibold text-foreground">{step.title}</h3>
          <p className="leading-relaxed text-muted-foreground">{step.description}</p>
        </div>
      </li>
    ))}
  </ol>
);

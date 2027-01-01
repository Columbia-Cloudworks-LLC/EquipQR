import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { findWorkflowVideo, workflowVideos } from '@/lib/workflowVideos';
import WorkflowVideos from './WorkflowVideos';

it('resolves every clip to its on-demand video and keeps a selected clip inside its topic', () => {
  for (const item of workflowVideos) {
    expect(item.src, item.id).toMatch(/\.mp4/);
    expect(findWorkflowVideo(item.article, 'Mobile', item.id)?.id).toBe(item.id);
  }
  expect(findWorkflowVideo('work-orders/track-a-service-request', 'Desktop', 'find-part')?.id)
    .toBe('how-track-a-service-request');
});

it('starts with a complete lesson before offering a shorter device example', () => {
  const article = 'field-work/update-work-order-status';
  expect(findWorkflowVideo(article, 'Mobile', null)?.id).toBe('how-update-work-order-status-complete');
  expect(findWorkflowVideo(article, 'Mobile', 'close')?.id).toBe('close');
});

it('opens a job tutorial from a deep link, with controls and a readable transcript', () => {
  const { container } = render(
    <MemoryRouter initialEntries={['/support?guide=work-orders%2Ftrack-a-service-request']}>
      <WorkflowVideos />
    </MemoryRouter>,
  );
  const selected = workflowVideos.find(item => item.id === 'how-track-a-service-request')!;
  expect(screen.getByRole('heading', { name: selected.title })).toBeVisible();
  expect(container.querySelector('video[controls]')).toHaveAttribute('src', selected.src);
  fireEvent.error(container.querySelector('video')!);
  expect(screen.getByRole('alert')).toHaveTextContent(/steps below/);
  selected.steps.forEach(text => expect(screen.getByText(text)).toBeVisible());
  fireEvent.click(screen.getByRole('button', { name: 'All tutorials' }));
  expect(screen.getByRole('searchbox')).toBeVisible();
});

it('lets the visitor search again when a link is stale', () => {
  render(<MemoryRouter initialEntries={['/support?guide=retired']}><WorkflowVideos /></MemoryRouter>);
  expect(screen.getByText(/no matching video/i)).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'AFKMT' } });
  fireEvent.click(screen.getByRole('button', { name: /find a part by SKU/i }));
  expect(screen.getByRole('heading', { name: /find a part by SKU/i })).toBeVisible();
});

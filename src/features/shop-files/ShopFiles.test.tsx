import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ShopFiles } from './ShopFiles';

it.each([true, false])('offers imports to both roles and restricts owner downloads (owner %s)', owner => {
  render(<QueryClientProvider client={new QueryClient()}>
    <ShopFiles org="shop" name="Demo" owner={owner} />
  </QueryClientProvider>);
  expect(screen.getByLabelText('Choose CSV file')).toBeInTheDocument();
  expect(!!screen.queryByRole('button', { name: 'Export all shop data' })).toBe(owner);
});

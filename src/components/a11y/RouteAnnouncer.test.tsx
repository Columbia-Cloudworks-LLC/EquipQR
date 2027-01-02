import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { RouteAnnouncer } from './RouteAnnouncer';

function PageA() {
  return (
    <main id="main-content" tabIndex={-1}>
      <h1 data-route-heading="true" tabIndex={-1}>
        Page A
      </h1>
      <Link to="/b">Go B</Link>
    </main>
  );
}

function PageB() {
  return (
    <main id="main-content" tabIndex={-1}>
      <h1 data-route-heading="true" tabIndex={-1}>
        Page B
      </h1>
    </main>
  );
}

function PageList() {
  const { search } = useLocation();
  return (
    <main id="main-content" tabIndex={-1}>
      <h1 data-route-heading="true" tabIndex={-1}>
        Work orders
      </h1>
      <span data-testid="location-search">{search}</span>
      <input aria-label="Filter" defaultValue="" />
      <Link to="/list?sort=name">Sort by name</Link>
    </main>
  );
}

describe('RouteAnnouncer', () => {
  afterEach(() => {
    cleanup();
  });

  it('focuses the route heading after client-side navigation', async () => {
    document.title = 'Page A | EquipQR';

    render(
      <MemoryRouter initialEntries={['/a']}>
        <RouteAnnouncer />
        <Routes>
          <Route path="/a" element={<PageA />} />
          <Route path="/b" element={<PageB />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('link', { name: /go b/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: /page b/i })).toHaveFocus();
    });

    const live = screen.getByRole('status');
    await waitFor(() => {
      expect(live.textContent?.length).toBeGreaterThan(0);
    });
  });

  it('waits for the lazy destination before reading its title and focusing it', async () => {
    document.title = 'Page A | EquipQR';
    const route = (loaded: boolean) => (
      <MemoryRouter initialEntries={['/a']}>
        <RouteAnnouncer />
        <Routes>
          <Route path="/a" element={<PageA />} />
          <Route path="/b" element={loaded ? <PageB /> : <div data-route-loading>Loading</div>} />
        </Routes>
      </MemoryRouter>
    );
    const view = render(route(false));
    fireEvent.click(screen.getByRole('link', { name: /go b/i }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    document.title = 'Page B | EquipQR';
    view.rerender(route(true));
    await waitFor(() => expect(screen.getByRole('heading')).toHaveFocus());
    expect(screen.getByRole('status')).toHaveTextContent('Navigated to Page B');
  });

  it('waits through successive authentication and page loading shells', async () => {
    const renderRoute = (stage: number) => (
      <MemoryRouter initialEntries={['/a']}>
        <RouteAnnouncer />
        <Routes>
          <Route path="/a" element={<PageA />} />
          <Route path="/b" element={stage === 2 ? <PageB /> : <div key={stage} data-route-loading>Loading</div>} />
        </Routes>
      </MemoryRouter>
    );
    const view = render(renderRoute(0));
    fireEvent.click(screen.getByRole('link', { name: /go b/i }));
    view.rerender(renderRoute(1));
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    view.rerender(renderRoute(2));
    await waitFor(() => expect(screen.getByRole('heading')).toHaveFocus());
  });

  it('does not announce or move focus when only the query string changes', async () => {
    document.title = 'List | EquipQR';

    render(
      <MemoryRouter initialEntries={['/list']}>
        <RouteAnnouncer />
        <Routes>
          <Route path="/list" element={<PageList />} />
        </Routes>
      </MemoryRouter>
    );

    const filter = screen.getByRole('textbox', { name: /filter/i });
    filter.focus();
    expect(filter).toHaveFocus();

    fireEvent.click(screen.getByRole('link', { name: /sort by name/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location-search')).toHaveTextContent('?sort=name');
    });

    expect(filter).toHaveFocus();
    const live = screen.getByRole('status');
    expect(live.textContent?.trim() ?? '').toBe('');
  });
});

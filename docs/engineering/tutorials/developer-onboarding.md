# Developer onboarding guide

Published documentation for this guide also lives at **`https://equipqr.info/getting-started/developer-onboarding`**.

## Welcome to EquipQR development

This tutorial takes you from a fresh checkout to a running local copy of EquipQR.

## Prerequisites

Before you begin, ensure you have the following installed on your development machine:

### Required software

Install the following software:

- **Node.js** — must satisfy `engines.node` in the root [`package.json`](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/package.json) (currently **Node 24.x LTS**). Use the latest **24.x** LTS release. [Download here](https://nodejs.org/)
- **npm** (comes with Node.js) - The project uses npm exclusively (no yarn, pnpm, or bun)
- **Docker Desktop** — required for the full local stack (`dev-start.bat` / Supabase). [Download here](https://www.docker.com/products/docker-desktop)
- **Git** - [Download here](https://git-scm.com/)
- **Modern Code Editor** - Use [VS Code](https://code.visualstudio.com/)

### Recommended VS Code extensions

```json
{
  "recommendations": [
    "bradlc.vscode-tailwindcss",
    "esbenp.prettier-vscode",
    "ms-vscode.vscode-typescript-next",
    "ms-vscode.vscode-eslint",
    "ms-vscode.vscode-json",
    "formulahendry.auto-rename-tag",
    "christian-kohler.path-intellisense",
    "ms-vscode.vscode-todo-highlight"
  ]
}
```

### Account requirements

Create the following accounts:

- **Supabase Account** - [Sign up here](https://supabase.com/)
- **GitHub Account** - For version control and collaboration

## Quick start (5-minute setup)

### 1. Clone the repository

```bash
git clone <repository-url>
cd equipqr
```

### 2. Install dependencies

```bash
npm ci
```

> **Note**: The project uses `npm ci` for consistent, reproducible installs. Never use other package managers.

### 3. Environment setup

The local stack writes the local Supabase URL and key to `.env.local`, so core development needs no shared credentials. The command only reads `.env` and `supabase/functions/.env`; create those yourself for optional integrations.
Deployed configuration lives only in GitHub Environments; see [agent secrets and access](../../operations/reference/agent-secrets-and-access.md).

```bash
# Start the full local stack
bash dev/linux/dev.sh start

# Optional: install the Cursor MCP config (tokens come from your exported env vars)
bash dev/ops/render-mcp.sh
```

For optional integrations, add the keys you need by hand:

```bash
cp .env.example .env
```

Then fill in `.env` with your Supabase credentials (minimum required):

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
```

> **📋 Full Reference**: The `.env.example` file contains detailed documentation for all environment variables, including descriptions, file references, and generation commands. See also:
> - **[Setup Guide - Environment Configuration](../how-to/set-up-developer-environment.md#environment-configuration)** - Overview of environment variable categories
> - **[Supabase Branch Secrets](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/docs/operations/how-to/configure-supabase-branch-secrets.md)** - Edge Function secrets for production/preview
> - **[Local Supabase Development](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/docs/engineering/how-to/develop-with-local-supabase.md)** - Local development environment setup

### 4. Start development server

Preferred:

```bash
bash dev/linux/dev.sh start
```

Manual fallback (when not using full local stack automation):

```bash
npm run dev
```

Visit `http://localhost:8080` to see the application running!

## Detailed setup guide

### Setting up Supabase

> **⚠️ IMPORTANT: Local Supabase is the standard development method.**
>
> All database development should be done locally first, then deployed to production. See [Local Supabase Development Guide](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/docs/engineering/how-to/develop-with-local-supabase.md) for complete setup instructions.

**For local development (recommended):**

1. **Install Docker** (required for local Supabase)
   - Download from [Docker Desktop](https://www.docker.com/products/docker-desktop)

2. **Set up local Supabase**:
   ```bash
   # Install dependencies (includes Supabase CLI as dev dependency)
   npm ci
   
   # Link to production project (for initial sync)
   npx supabase login
   npx supabase link --project-ref your-project-ref
   
   # Pull existing migrations from production
   npx supabase db pull
   
   # Start local Supabase instance
   npx supabase start
   ```

3. **Configure local environment**:
   - Preferred: run `bash dev/linux/dev.sh start`; it writes the local Supabase URL and key to `.env.local`
   - Manual fallback: create `.env.local` with local Supabase credentials from `npx supabase status`
   - Use local Supabase URL from `supabase/config.toml` or `npx supabase status` (default: `http://localhost:54321`)

**For production access (initial setup only):**

1. **Get Production Credentials** (if needed for initial sync)
   - Navigate to Settings > API in Supabase Dashboard
   - Copy your Project URL and anon/public key
   - These credentials serve linking and the initial migration sync

> **Note**: Supabase CLI is included as a dev dependency. Use `npx supabase` commands. Do NOT install globally with `npm install -g supabase` as global installation is not supported.

### Development workflow

#### Daily development commands

```bash
# Start development server
npm run dev

# Run tests
npm run test

# Run tests with coverage
npm run test:coverage

# Run linting
npm run lint

# Type checking
npm run type-check

# Build for production
npm run build
```

#### Git workflow (feat → preview → main)

See **[Git and Deploy](../../operations/concepts/git-and-deploy.md)** and **[Development Lifecycle](../concepts/development-lifecycle.md)**:

1. **Branch off `preview`**

   ```bash
   git fetch origin preview
   git switch -c feat/<short-name> origin/preview
   ```

2. **Implement, verify locally, commit**

3. **Push work branch** — Vercel Preview builds; test on the commit-specific **`*.vercel.app`** URL. After merge to git **`preview`**, **`preview.equipqr.app`** updates.

   ```bash
   git push -u origin HEAD
   ```

4. **Open PR to `preview`**, CI green, merge → integration hostname updates. Ship production later via **`preview` → `main`** / `/release` → **Production Release Readiness** promotes **equipqr.app**.

   A stacked pull request is a chain of those PRs (bottom base `preview`, each next base is the parent branch), not extra commits on one branch. See [Stacked pull requests](../concepts/stacked-pull-requests.md).

## Project structure deep dive

```text
src/
├── components/          # React components
│   ├── ui/             # Reusable UI components (shadcn/ui)
│   ├── equipment/      # Equipment-specific components
│   ├── work-orders/    # Work order components
│   ├── teams/          # Team management components
│   ├── auth/           # Authentication components
│   └── layout/         # Layout components (sidebar, nav, etc.)
├── pages/              # Route-level page components
├── hooks/              # Custom React hooks
├── services/           # API service layer
├── utils/              # Utility functions
├── types/              # TypeScript type definitions
├── contexts/           # React Context providers
├── integrations/       # Third-party integrations (Supabase)
└── test/               # Test utilities and setup
```

### Key architectural patterns

#### 1. Component organization
Components live in the following places:

- **Pages**: Route-level components in `src/pages/`
- **Feature Components**: Domain-specific components in `src/components/[feature]/`
- **UI Components**: Reusable primitives in `src/components/ui/`

#### 2. Data fetching
Data fetching follows these conventions:

- **TanStack Query** for server state management
- **Custom Hooks** for data operations
- **Supabase Client** for database operations

#### 3. State management
Each kind of state has one home:

- **Server State**: TanStack Query
- **Global State**: React Context
- **Local State**: useState/useReducer

#### 4. Styling
Styling follows these conventions:

- **Tailwind CSS** for utility-first styling
- **shadcn/ui** for component primitives
- **CSS Variables** for theming

## Development guidelines

### Code style

#### TypeScript usage
```typescript
// ✅ Good: Proper typing
interface EquipmentProps {
  equipment: Equipment;
  onEdit: (id: string) => void;
}

const EquipmentCard: React.FC<EquipmentProps> = ({ equipment, onEdit }) => {
  // Implementation
};

// ❌ Bad: Using any
const EquipmentCard = ({ equipment }: any) => {
  // Implementation
};
```

#### Component patterns
```typescript
// ✅ Good: Focused component with single responsibility
const EquipmentStatus = ({ status }: { status: Equipment['status'] }) => {
  const statusConfig = {
    active: { color: 'green', label: 'Active' },
    maintenance: { color: 'yellow', label: 'Maintenance' },
    inactive: { color: 'gray', label: 'Inactive' }
  };
  
  return (
    <Badge className={`bg-${statusConfig[status].color}-100`}>
      {statusConfig[status].label}
    </Badge>
  );
};
```

#### Error handling
```typescript
// ✅ Good: Proper error handling
const useEquipment = (orgId: string) => {
  return useQuery({
    queryKey: ['equipment', orgId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('equipment')
        .select('*')
        .eq('organization_id', orgId);
      
      if (error) {
        console.error('Failed to fetch equipment:', error);
        throw new Error(`Failed to load equipment: ${error.message}`);
      }
      
      return data;
    },
    retry: 3,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000)
  });
};
```

### Testing guidelines

#### Writing tests
```typescript
// Example test structure
describe('EquipmentCard', () => {
  const mockEquipment: Equipment = {
    id: '1',
    name: 'Test Equipment',
    status: 'active',
    // ... other required fields
  };

  it('renders equipment name correctly', () => {
    render(<EquipmentCard equipment={mockEquipment} onEdit={vi.fn()} />);
    expect(screen.getByText('Test Equipment')).toBeInTheDocument();
  });

  it('calls onEdit when edit button is clicked', async () => {
    const onEdit = vi.fn();
    render(<EquipmentCard equipment={mockEquipment} onEdit={onEdit} />);
    
    await user.click(screen.getByRole('button', { name: /edit/i }));
    expect(onEdit).toHaveBeenCalledWith('1');
  });
});
```

## Common development tasks

### Adding a new feature

To add a feature, complete the following steps:

1. **Create Feature Branch**
   ```bash
   git checkout -b feature/new-feature
   ```

2. **Create Components**
   ```bash
   # Create component files
   mkdir src/components/new-feature
   touch src/components/new-feature/NewFeature.tsx
   touch src/components/new-feature/NewFeatureForm.tsx
   ```

3. **Add Types**
   ```typescript
   // src/types/newFeature.ts
   export interface NewFeature {
     id: string;
     name: string;
     // ... other fields
   }
   ```

4. **Create API Service**
   ```typescript
   // src/services/newFeatureService.ts
   export const newFeatureService = {
     async getAll(orgId: string) {
       const { data, error } = await supabase
         .from('new_features')
         .select('*')
         .eq('organization_id', orgId);
       
       if (error) throw error;
       return data;
     }
   };
   ```

5. **Add Tests**
   ```typescript
   // src/components/new-feature/NewFeature.test.tsx
   import { render, screen } from '@testing-library/react';
   import { NewFeature } from './NewFeature';
   
   describe('NewFeature', () => {
     it('renders correctly', () => {
       render(<NewFeature />);
       // Test assertions
     });
   });
   ```

### Database changes

> **⚠️ IMPORTANT: Local-First Development**
>
> All database migrations must be developed and tested locally before deploying to production.

**Standard workflow:**

1. **Create Migration** (if needed)
   ```bash
   npm run db:migration:new -- add_new_feature_table
   ```

2. **Write Migration SQL**
   ```sql
   -- supabase/migrations/timestamp_add_new_feature_table.sql
   CREATE TABLE IF NOT EXISTS new_features (
     id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
     name TEXT NOT NULL,
     organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
     created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
   );
   
   -- Enable RLS
   ALTER TABLE new_features ENABLE ROW LEVEL SECURITY;
   
   -- Add policies
   CREATE POLICY "Users can view org features" ON new_features
     FOR SELECT USING (organization_id IN (
       SELECT organization_id FROM organization_members 
       WHERE user_id = auth.uid() AND status = 'active'
     ));
   ```

3. **Test Locally** (REQUIRED before production deployment)
   ```bash
   # Reset local database and apply all migrations
   npx supabase db reset
   
   # Verify schema matches expectations
   npx supabase db diff
   ```

4. **Update Types**
   ```bash
   npx supabase gen types typescript --local > src/integrations/supabase/types.ts
   ```

5. **Deploy to Production** (only after local testing succeeds)
   ```bash
   npx supabase db push --linked
   ```

**Note**: See [Local Supabase Development Guide](https://github.com/Columbia-Cloudworks-LLC/EquipQR/blob/main/docs/engineering/how-to/develop-with-local-supabase.md) for detailed setup instructions.

## Troubleshooting common issues

### Environment issues

**Problem**: "Missing required Supabase environment variables"
```bash
# Solution: Check your .env file
cat .env

# Ensure you have:
VITE_SUPABASE_URL=https://...
VITE_SUPABASE_ANON_KEY=eyJ...
```

**Problem**: Development server does not start
```bash
# Solution: Clear cache and reinstall
rm -rf node_modules package-lock.json
npm install
npm run dev
```

### Database issues

**Problem**: Database connection errors
```bash
# Check Supabase project status
npx supabase status

# Reset local database
npx supabase db reset
```

**Problem**: RLS policy errors
```sql
-- Check your policies in Supabase dashboard
-- Ensure user has proper organization membership
```

### Build issues

**Problem**: TypeScript errors
```bash
# Run type checking
npm run type-check

# Fix common issues:
# 1. Missing imports
# 2. Incorrect types
# 3. Unused variables
```

**Problem**: Bundle size too large
```bash
# Analyze bundle
npm run analyze

# Common solutions:
# 1. Lazy load components
# 2. Remove unused dependencies
# 3. Optimize imports
```

## Getting help

### Resources

The following resources answer most questions:

- **Documentation**: Check the `docs/` folder
- **API Reference**: `docs/engineering/reference/api-reference.md`
- **Architecture Guide**: `docs/engineering/concepts/architecture.md`
- **Setup Guide**: `docs/engineering/how-to/set-up-developer-environment.md`
- **Environment Variables**: `.env.example` (source of truth)

### Team communication

The team communicates through the following channels:

- **Code Reviews**: All changes require PR review
- **Questions**: Create GitHub issues for technical questions
- **Discussions**: Use GitHub Discussions for broader topics

### Development tools

```bash
# Useful development commands
npm run lint          # Check code style
npm run type-check    # Check TypeScript
npm run test:coverage # Run tests with coverage
npm run size-check    # Check bundle size
```

## Next steps

Continue with the following activities:

1. **Explore the Codebase**: Start with `src/App.tsx` and follow the component tree
2. **Read the Documentation**: Review `docs/engineering/concepts/architecture.md` and `docs/engineering/how-to/set-up-developer-environment.md`
3. **Run Tests**: Execute `npm run test` to understand the testing patterns
4. **Make a Small Change**: Try updating a component or adding a new feature
5. **Join the Team**: Participate in code reviews and team discussions

Welcome to the EquipQR development team!

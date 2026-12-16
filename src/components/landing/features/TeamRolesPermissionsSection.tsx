import { FeatureSection } from './FeatureSection';

const ORG_ROLES = [
  {
    title: 'Owner',
    description:
      'Full account control. Manages billing, integrations, and all organization settings. Can promote or remove any member.',
  },
  {
    title: 'Admin',
    description:
      'Manages members, teams, and equipment organization-wide. Cannot change billing or owner-level settings.',
  },
  {
    title: 'Member',
    description:
      'Works within the teams they belong to. Sees only the equipment and work orders assigned to their teams.',
  },
] as const;

const TEAM_ROLES = [
  {
    title: 'Manager',
    description:
      'Manages team members, equipment assignments, and QuickBooks customer mappings. Can create and close work orders.',
  },
  {
    title: 'Technician',
    description:
      "Creates and updates work orders, completes PM checklists, and logs scan activity for their team's equipment.",
  },
  {
    title: 'Requestor',
    description:
      "Designed for trusted customers. A Requestor can scan a machine's QR code to submit a work order request directly — no phone call required.",
  },
  {
    title: 'Viewer',
    description:
      'Read-only access to team equipment and work orders. Useful for customers, inspectors, or stakeholders who need visibility without edit rights.',
  },
] as const;

const RoleList = ({
  title,
  subtitle,
  roles,
}: {
  title: string;
  subtitle: string;
  roles: readonly { title: string; description: string }[];
}) => (
  <div className="border-t pt-5">
    <h3 className="text-lg font-bold text-foreground mb-1">{title}</h3>
    <p className="text-sm text-muted-foreground mb-5">{subtitle}</p>
    <div className="space-y-4">
      {roles.map((role) => (
        <div key={role.title}>
          <p className="font-semibold text-foreground">{role.title}</p>
          <p className="text-sm text-muted-foreground">{role.description}</p>
        </div>
      ))}
    </div>
  </div>
);

export const TeamRolesPermissionsSection = () => (
  <FeatureSection
    title="Roles & Permissions"
      description="Organization roles apply across the shop. Team roles set access for each crew."
  >
    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
      <RoleList
        title="Organization Roles"
        subtitle="Set once per member when they join your organization."
        roles={ORG_ROLES}
      />
      <RoleList
        title="Team Roles"
        subtitle="Assigned independently per team, giving fine-grained control within each crew."
        roles={TEAM_ROLES}
      />
    </div>
  </FeatureSection>
);

const labels: Record<string, string> = {
  openid: 'Verify your identity',
  profile: 'Read your profile',
  email: 'Read your email address',
  'admin.directory.user.readonly': 'Read directory user profiles',
  'drive.readonly': 'View and download all Drive files',
  'drive.file': 'Create, edit and delete files you use with EquipQR',
  documents: 'Read, create, edit and delete all Google Docs',
  spreadsheets: 'Read, create, edit and delete all Google Sheets',
};

export function permissionLabel(scope: string) {
  return labels[scope.replace(/^https:\/\/www\.googleapis\.com\/auth\/(userinfo\.)?/, '')] ?? 'Additional Google permission';
}

export function WorkspacePermissions() {
  return (
    <span>
      Google may combine prior approvals with directory access. These can let EquipQR view and download all Drive files,
      edit or delete files you use with EquipQR, and read, create, edit or delete all Google Docs and Sheets.
      Review the account and permissions before continuing.
    </span>
  );
}

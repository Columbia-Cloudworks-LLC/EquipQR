import React from 'react';

type SignUpInviteBannerProps = {
  invitedOrgName: string;
};

const SignUpInviteBanner: React.FC<SignUpInviteBannerProps> = ({ invitedOrgName }) => (
  <div className="bg-info/10 border border-info/30 rounded-lg p-3 text-sm">
    <p className="text-info">
      To join <strong>{invitedOrgName}</strong>, sign in and accept the invitation. Reopen the original link if needed. Choose a different name for your own workspace below.
    </p>
  </div>
);

export default SignUpInviteBanner;

import { isSingleUserShop } from '@/utils/singleUserShop';

import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCreateInvitation } from '@/features/organization/hooks/useOrganizationInvitations';
import { useOrganization } from '@/contexts/OrganizationContext';
import { toast } from 'sonner';

interface SimplifiedInvitationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SimplifiedInvitationDialog: React.FC<SimplifiedInvitationDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'member'>('member');
  const { currentOrganization } = useOrganization();
  const createInvitation = useCreateInvitation(currentOrganization?.id || '');

  const close = () => {
    setEmail('');
    setRole('member');
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!currentOrganization?.id) {
      toast.error('No organization selected');
      return;
    }

    if (!email.trim()) {
      toast.error('Email is required');
      return;
    }

    try {
      await createInvitation.mutateAsync({
        email: email.trim(),
        role,
      });
    } catch {
      // Swallowed: the mutation hook surfaces the error toast; rethrowing here
      // would only produce an unhandled rejection in the submit handler.
    } finally {
      // Close on every terminal outcome (#1081): the mutation hook already
      // surfaces success/error toasts, so keeping the modal open on failure
      // only hides that feedback behind the dialog overlay.
      close();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !createInvitation.isPending) close(); }}>
      <DialogContent className="w-[calc(100%_-_2rem)] max-h-[calc(100dvh_-_2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite New Member</DialogTitle>
          <DialogDescription>
            Invite someone to <strong>{currentOrganization?.name}</strong>.
            {isSingleUserShop(currentOrganization) && (
              <> Use their own email address. You can keep working on your own until they accept.</>
            )}
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email Address</Label>
            <Input
              id="email"
              type="email"
              placeholder="Enter email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="role">Role</Label>
            <Select value={role} onValueChange={(value: 'admin' | 'member') => setRole(value)}>
              <SelectTrigger id="role">
                <SelectValue placeholder="Select a role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground" role="status">
              {role === 'admin'
                ? 'Admins can manage people and Google Workspace. QuickBooks access requires a separate grant.'
                : 'After they join, add them to the equipment team as a technician or manager to assign them work. Members cannot manage organization settings.'}
            </p>
          </div>
          
          <div className="flex justify-end space-x-2">
            <Button
              type="button"
              variant="outline"
              disabled={createInvitation.isPending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createInvitation.isPending}
            >
              {createInvitation.isPending ? 'Sending...' : 'Send Invitation'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

import type { SessionOrganization } from '@/types/session';

type Shop = Pick<SessionOrganization, 'memberCount' | 'userRole' | 'userStatus' | 'isSupportAccess'>;

/** Presentation and defaults only. Role checks still govern every operation. */
export function isSingleUserShop(shop: Shop | null | undefined): boolean {
  return shop?.userRole === 'owner' && shop.userStatus === 'active' &&
    !shop.isSupportAccess && shop.memberCount === 1;
}

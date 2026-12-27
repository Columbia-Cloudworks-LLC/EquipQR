import { useRef } from 'react';
import { Menu } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import {
  Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet';
import { EquipQrMark } from './EquipQrMark';
import { shopPages } from '@/lib/shopPages';
import './shop.css';

const links = [
  <Link key="features" to="/#features">Features</Link>,
  ...shopPages.map(({ path, navLabel }) => (
    <NavLink key={path} to={path}>{navLabel}</NavLink>
  )),
];

export default function LandingHeader() {
  const followedLink = useRef(false);
  return (
    <header className="shop-header">
      <div className="shop-wrap">
        <Link className="shop-brand" to="/">
          <svg aria-hidden="true" viewBox="850 365 222 222" width="36" height="36"><EquipQrMark /></svg>
          EquipQR
        </Link>
        <nav aria-label="Main navigation">{links}</nav>
        <Link className="shop-signin" to="/auth?tab=signin">Sign in</Link>
        <Link className="shop-button" to="/auth?tab=signup">
          Start Free
        </Link>
        <Sheet>
          <SheetTrigger className="shop-menu" aria-label="Open navigation menu">
            <Menu aria-hidden />
          </SheetTrigger>
          <SheetContent className="shop-drawer" side="right" onCloseAutoFocus={event => {
            if (!followedLink.current) return;
            followedLink.current = false;
            event.preventDefault();
            // The drawer focus trap may still be active during the anchor jump.
            if (window.location.hash === '#features') document.getElementById('features')?.focus({ preventScroll: true });
          }}>
            <SheetHeader>
              <SheetTitle>EquipQR</SheetTitle>
              <SheetDescription className="sr-only">Site navigation and account access</SheetDescription>
            </SheetHeader>
            <nav aria-label="Mobile navigation" onClickCapture={event => {
              if (event.target instanceof Element && event.target.closest('a') && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
                followedLink.current = true;
              }
            }}>
              {links.map(link => <SheetClose key={link.key} asChild>{link}</SheetClose>)}
              <SheetClose asChild><Link to="/auth?tab=signin">Sign in</Link></SheetClose>
              <SheetClose asChild>
                <Link className="shop-button" to="/auth?tab=signup">Start Free</Link>
              </SheetClose>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}

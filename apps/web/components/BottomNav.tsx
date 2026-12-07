"use client";

// Fixed bottom navigation, left to right: Explore, Cookbook, a raised Create
// button, Shop, Account. The tab for the current route is emerald with a
// sage-light pill behind its icon and is marked aria-current="page". It is the
// one navigation pattern at every width: on wide screens it stays centered
// under the 45rem app column. Sits above the iPhone home indicator via the
// safe-area inset. Hidden on full-screen flows that have their own controls:
// recipe pages (Save bar), job processing, and Settings (back button).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenIcon, CartIcon, HomeIcon, PlusIcon, UserIcon } from "./icons";

const TABS = [
  { href: "/", label: "Explore", Icon: HomeIcon, match: ["/", "/explore"] },
  { href: "/cookbook", label: "Cookbook", Icon: BookOpenIcon, match: ["/cookbook", "/my-recipes"] },
  { href: "/create", label: "Create", Icon: PlusIcon, match: ["/create"] },
  { href: "/shop", label: "Shop", Icon: CartIcon, match: ["/shop"] },
  { href: "/account", label: "Account", Icon: UserIcon, match: ["/account", "/login"] },
] as const;

// Routes that hide the nav (they have their own bottom or back controls).
const HIDDEN = ["/recipe", "/create/processing", "/create/already", "/account/settings"];

// True when `pathname` is `prefix` or one of its child routes.
function under(pathname: string, prefix: string) {
  return prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(`${prefix}/`);
}

// Renders the five tabs; Create is the raised circular button in the middle.
export default function BottomNav() {
  const pathname = usePathname() ?? "";
  if (HIDDEN.some((prefix) => under(pathname, prefix))) return null;

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[45rem] border-t-[1.5px] border-line bg-paper px-2 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2.5 sm:px-6"
    >
      <ul className="flex items-end">
        {TABS.map(({ href, label, Icon, match }) => {
          const active = match.some((prefix) => under(pathname, prefix));
          if (href === "/create") {
            return (
              <li key={href} className="flex flex-1 justify-center">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className="-mt-7 flex flex-col items-center gap-1 rounded-2xl text-xs font-bold text-brand"
                >
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-[0_6px_14px_rgba(11,107,58,0.28)] hover:bg-brand-dark">
                    <PlusIcon width={28} height={28} strokeWidth={2.4} />
                  </span>
                  {label}
                </Link>
              </li>
            );
          }
          return (
            <li key={href} className="flex flex-1 justify-center">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 min-w-11 flex-col items-center gap-1 rounded-2xl text-xs font-bold ${
                  active ? "text-brand" : "text-ink-soft hover:text-ink"
                }`}
              >
                <span
                  className={`flex h-[30px] w-[52px] items-center justify-center rounded-[15px] ${
                    active ? "bg-sage-soft" : ""
                  }`}
                >
                  <Icon width={24} height={24} />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

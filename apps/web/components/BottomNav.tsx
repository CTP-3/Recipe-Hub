"use client";

// Fixed bottom navigation: Explore, Cookbook, a raised Create button, and
// Account. The tab for the current route is emerald with a pale pill behind
// its icon and is marked aria-current="page". Sits above the iPhone home
// indicator via the safe-area inset. Hidden on recipe pages (/recipe/:id),
// which have their own Save bar instead.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpenIcon, HomeIcon, PlusIcon, UserIcon } from "./icons";

const TABS = [
  { href: "/", label: "Explore", Icon: HomeIcon, match: ["/", "/explore"] },
  { href: "/cookbook", label: "Cookbook", Icon: BookOpenIcon, match: ["/cookbook", "/my-recipes"] },
  { href: "/create", label: "Create", Icon: PlusIcon, match: ["/create"] },
  { href: "/account", label: "Account", Icon: UserIcon, match: ["/account"] },
] as const;

// True when `pathname` is the tab's route or one of its child routes.
function isActive(pathname: string, match: readonly string[]) {
  return match.some((prefix) =>
    prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// Renders the four tabs; Create is the raised circular button in the middle.
export default function BottomNav() {
  const pathname = usePathname() ?? "";
  if (pathname === "/recipe" || pathname.startsWith("/recipe/")) return null;

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-[45rem] border-t-[1.5px] border-line bg-paper px-[22px] pb-[calc(24px+env(safe-area-inset-bottom))] pt-3"
    >
      <ul className="flex items-end justify-between">
        {TABS.map(({ href, label, Icon, match }) => {
          const active = isActive(pathname, match);
          if (href === "/create") {
            return (
              <li key={href} className="w-16">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className="-mt-[26px] flex flex-col items-center gap-1 text-[11px] font-bold text-brand"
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
            <li key={href} className="w-16">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 flex-col items-center gap-1 text-[11px] font-bold ${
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

import { Menu, MessageCircle, Search, ShoppingCart, User, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AnnouncementBar } from "@/components/PromoBanners";
import { Input } from "@/components/ui/input";
import { useCustomer } from "@/lib/account";
import { listenForOutboundClicks } from "@/lib/analytics";
import { useCart } from "@/lib/cart";
import { useLang, useLocalHref, useT } from "@/lib/i18n";
import { enPathFor, MS_HOME, msPathFor } from "@/lib/locales";
import { LOGO_SRC, useSiteInfo, whatsappLink } from "@/lib/site";
import { TRADING_PATH } from "@/lib/trading";
import { legalName, POLICY_LINKS, telHref } from "@/pages/PolicyPages";
import { cn } from "@/lib/utils";

function CartLink() {
  const { count } = useCart();
  const t = useT();
  return (
    <Link
      to="/cart"
      className="hover:bg-accent focus-visible:ring-ring/50 relative grid size-10 place-items-center rounded-lg outline-none focus-visible:ring-[3px]"
      aria-label={count > 0 ? t(count === 1 ? "Cart, {n} item" : "Cart, {n} items", { n: count }) : t("Cart")}
      data-testid="header-cart"
    >
      <ShoppingCart className="size-5" />
      <span className="sr-only">{t("Cart")}</span>
      {count > 0 && (
        <span className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-semibold">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

function AccountLink() {
  const { customer } = useCustomer();
  const t = useT();
  const firstName = customer?.name?.split(" ")[0];
  return (
    <Link
      to={customer ? "/account/orders" : "/account/login"}
      className="hover:bg-accent focus-visible:ring-ring/50 flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg px-2.5 outline-none focus-visible:ring-[3px]"
      aria-label={customer ? t("My account") : t("Log in")}
      data-testid="header-account"
    >
      <User className="size-5" />
      <span className="hidden max-w-24 truncate text-sm font-medium xl:inline">{customer ? firstName || t("Account") : t("Log in")}</span>
    </Link>
  );
}

function HeaderSearch() {
  const navigate = useNavigate();
  const t = useT();
  const [q, setQ] = useState("");
  const onSubmit = (e) => {
    e.preventDefault();
    navigate(q.trim() ? `/products?q=${encodeURIComponent(q.trim())}` : "/products");
  };
  return (
    <form onSubmit={onSubmit} className="relative mr-1 hidden w-56 md:block lg:w-40 xl:w-56" role="search">
      <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search NTAG215, ACR122U…")} className="pl-9" aria-label={t("Search products")} />
    </form>
  );
}

/**
 * EN | BM, each linking to this page in that language. Pages without a Bahasa Malaysia version lead to its
 * home page (lib/locales.js says which pages have one).
 */
function LanguageSwitcher({ className }) {
  const { pathname, search } = useLocation();
  const lang = useLang();
  const t = useT();
  const options = [
    { code: "en", label: "EN", name: "English", to: lang === "en" ? pathname + search : enPathFor(pathname) },
    { code: "ms", label: "BM", name: "Bahasa Malaysia", to: lang === "ms" ? pathname + search : (msPathFor(pathname + search) ?? MS_HOME) },
  ];
  return (
    <div role="group" aria-label={t("Language")} className={cn("flex shrink-0 items-center rounded-lg border p-0.5 text-xs font-semibold", className)} data-testid="language-switcher">
      {options.map((o) => (
        <Link
          key={o.code}
          to={o.to}
          lang={o.code}
          hrefLang={o.code}
          title={o.name}
          aria-label={o.name}
          aria-current={o.code === lang ? "true" : undefined}
          className={cn(
            "focus-visible:ring-ring/50 rounded-md px-2 py-1 outline-none focus-visible:ring-[3px]",
            o.code === lang ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </Link>
      ))}
    </div>
  );
}

const NAV = [
  { to: "/", label: "Home", end: true },
  { to: "/products", label: "Shop" },
  { to: "/about", label: "About Us" },
  { to: "/contact", label: "Contact Us" },
  { to: "/track", label: "Track Order" },
];

const navClass = ({ isActive }) =>
  cn(
    "relative py-1 text-sm font-medium whitespace-nowrap transition-colors hover:text-foreground",
    "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-brand-orange after:transition-transform",
    isActive ? "text-foreground after:scale-x-100" : "text-muted-foreground after:scale-x-0",
  );

function Logo({ className }) {
  const t = useT();
  const localHref = useLocalHref();
  return (
    <Link to={localHref("/")} className={cn("flex shrink-0 items-center gap-2.5", className)} aria-label={t("WYR Technology home")}>
      <img src={LOGO_SRC} alt={t("WYR logo")} width="318" height="178" className="h-8 w-auto" />
      <span className="leading-none">
        <span className="block text-[15px] font-bold tracking-tight">WYR Technology</span>
        <span className="text-muted-foreground block text-[10px] font-medium tracking-[0.14em] uppercase">NFC · RFID · UHF</span>
      </span>
    </Link>
  );
}

function FooterColumn({ title, children }) {
  return (
    <div>
      <p className="text-sm font-semibold text-white">{title}</p>
      <div className="mt-4 flex flex-col gap-2.5">{children}</div>
    </div>
  );
}

function FooterLink({ to, href, children, ...props }) {
  const className = "w-fit text-sm transition-colors hover:text-white";
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  ) : (
    <Link to={to} className={className} {...props}>
      {children}
    </Link>
  );
}

/** This page in the other language, or that language's home page: the same targets as LanguageSwitcher, spelled out. */
function FooterLanguageLink() {
  const { pathname, search } = useLocation();
  const lang = useLang();
  const other =
    lang === "ms"
      ? { code: "en", name: "English", to: enPathFor(pathname) }
      : { code: "ms", name: "Bahasa Malaysia", to: msPathFor(pathname + search) ?? MS_HOME };
  return (
    <FooterLink to={other.to} lang={other.code} hrefLang={other.code} data-testid="footer-language">
      {other.name}
    </FooterLink>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const site = useSiteInfo();
  const lang = useLang();
  const t = useT();
  const localHref = useLocalHref();
  const whatsapp = whatsappLink(site.whatsappNumber, t("Hi WYR Technology, I have a question."));
  // The server writes the same value into the page (server/src/seo.js); this follows in-app navigation.
  useEffect(() => void (document.documentElement.lang = lang), [lang]);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => listenForOutboundClicks(), []);
  // Not on the first page: a server-rendered page can already be scrolled before this runs.
  // Braces matter: newer Chrome returns a Promise from scrollTo, and React would call it as the cleanup.
  const shownPath = useRef(pathname);
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-svh flex-col">
      <AnnouncementBar />
      <header className="bg-background/85 sticky top-0 z-40 border-b backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Logo />
          <nav className="hidden items-center gap-5 lg:flex xl:gap-6" aria-label={t("Main")}>
            {NAV.map((n) => (
              <NavLink key={n.to} to={localHref(n.to)} end={n.end} className={navClass}>
                {t(n.label)}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <HeaderSearch />
            <LanguageSwitcher className="mr-1 hidden sm:flex" />
            <AccountLink />
            <CartLink />
            <button
              className="hover:bg-accent grid size-10 place-items-center rounded-lg lg:hidden"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? t("Close menu") : t("Open menu")}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="bg-background border-t px-4 pt-2 pb-4 lg:hidden" aria-label={t("Mobile")}>
            <LanguageSwitcher className="mt-1 mb-3 w-fit sm:hidden" />
            <form
              role="search"
              className="relative mb-2 md:hidden"
              onSubmit={(e) => {
                e.preventDefault();
                const q = new FormData(e.currentTarget).get("q")?.toString().trim();
                navigate(q ? `/products?q=${encodeURIComponent(q)}` : "/products");
              }}
            >
              <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input name="q" placeholder={t("Search products")} className="pl-9" aria-label={t("Search products")} />
            </form>
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={localHref(n.to)}
                end={n.end}
                className={({ isActive }) => cn("block rounded-lg px-3 py-2.5 text-sm font-medium", isActive ? "bg-accent text-foreground" : "text-muted-foreground")}
              >
                {t(n.label)}
              </NavLink>
            ))}
            <NavLink
              to="/account/orders"
              className={({ isActive }) => cn("mt-1 block rounded-lg border-t px-3 pt-3.5 pb-2.5 text-sm font-medium", isActive ? "text-foreground" : "text-muted-foreground")}
            >
              {t("My account")}
            </NavLink>
          </nav>
        )}
      </header>

      <main className="flex-1">
        <ErrorBoundary resetKey={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <footer className="bg-brand-navy mt-20 text-slate-300">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-5">
          <div className="sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-2.5">
              <span className="rounded-lg bg-white p-1.5">
                <img src={LOGO_SRC} alt="WYR Technology, Kuala Lumpur" width="318" height="178" loading="lazy" className="h-6 w-auto" />
              </span>
              <span className="font-bold text-white">WYR Technology</span>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed">{t("NFC tags, RFID cards and readers. Ready stock, shipped from Kuala Lumpur.")}</p>
            <p className="mt-3 max-w-xs text-sm leading-relaxed">{t("Secure payment by FPX online banking through ToyyibPay.")}</p>
          </div>
          <FooterColumn title={t("Shop")}>
            <FooterLink to="/products">{t("All products")}</FooterLink>
            <FooterLink to={localHref("/products?category=nfc-tags")}>{t("NFC tags & stickers")}</FooterLink>
            <FooterLink to="/products?category=rfid-cards">{t("RFID cards & key fobs")}</FooterLink>
            <FooterLink to={localHref("/products?category=readers-writers")}>{t("Readers & writers")}</FooterLink>
            <FooterLink to="/eink-converter">{t("E-ink card image converter")}</FooterLink>
            <FooterLink to={TRADING_PATH}>{t("Trading Tools")}</FooterLink>
          </FooterColumn>
          <FooterColumn title={t("Company")}>
            <FooterLink to="/about">{t("About us")}</FooterLink>
            <FooterLink to="/contact">{t("Contact us")}</FooterLink>
            <FooterLink to="/account/orders">{t("My account")}</FooterLink>
            {site.shopeeUrl && <FooterLink href={site.shopeeUrl}>{t("Shopee store")}</FooterLink>}
            <FooterLanguageLink />
          </FooterColumn>
          <FooterColumn title={t("Customer care")}>
            <FooterLink to="/track">{t("Track order")}</FooterLink>
            {POLICY_LINKS.map((l) => (
              <FooterLink key={l.to} to={l.to}>
                {t(l.label)}
              </FooterLink>
            ))}
          </FooterColumn>
          <FooterColumn title={t("Talk to us")}>
            {whatsapp ? (
              <a href={whatsapp} target="_blank" rel="noreferrer" className="bg-brand-orange hover:bg-brand-orange-deep inline-flex w-fit items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors">
                <MessageCircle className="size-4" />
                {t("WhatsApp us")}
              </a>
            ) : (
              <FooterLink to="/contact">{t("Contact options")}</FooterLink>
            )}
            {site.business?.phone && (
              <a href={telHref(site.business.phone)} className="w-fit text-sm hover:text-white">
                {site.business.phone}
              </a>
            )}
            {site.business?.email && (
              <a href={`mailto:${site.business.email}`} className="w-fit text-sm break-all hover:text-white">
                {site.business.email}
              </a>
            )}
            <p className="text-sm whitespace-pre-line">{site.business?.address ?? "Kuala Lumpur, Malaysia"}</p>
          </FooterColumn>
        </div>
        <p className="border-t border-white/10 py-5 text-center text-xs text-slate-400">© {new Date().getFullYear()} {legalName(site.business)}, Malaysia</p>
      </footer>
    </div>
  );
}

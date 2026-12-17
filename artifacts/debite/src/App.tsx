import {
  type ImgHTMLAttributes,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  Clock3,
  Coffee,
  Flame,
  HeartHandshake,
  Instagram,
  MapPin,
  Menu as MenuIcon,
  MessageCircle,
  Minus,
  PackageCheck,
  Phone,
  Plus,
  Quote,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Soup,
  Sparkles,
  Star,
  Store,
  Truck,
  Utensils,
  X,
  Zap,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  createOrder as createOrderRequest,
  getGetAdminSessionQueryKey,
  getListAdminOrdersQueryKey,
  getListMenuQueryKey,
  getListOrdersQueryKey,
  type AdminOrder,
  type AdminOrderStatus,
  type MenuItem,
  type Order,
  type OrderInput,
  type OrderStatus,
  useCancelOrder,
  useListMenu,
  useListOrders,
  useAdminLogin,
  useGetAdminSession,
  useListAdminOrders,
  useTrackOrder,
  useUpdateAdminOrderStatus,
  useUpdateMenuAvailability,
  useUpdateOrderPayment,
  useUpdateOrderStatus,
} from "@workspace/api-client-react";
import { ErrorBoundary } from "@/components/error-boundary";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import logoPath from "@assets/debite-logo.png";
import {
  Link,
  Route,
  Switch,
  Router as WouterRouter,
  useLocation,
} from "wouter";
import {
  AdminMenuManagement,
  RevenueAnalytics,
} from "@/pages/admin-extensions";

type CartLine = {
  item: MenuItem;
  quantity: number;
  customizations: Record<string, string>;
  unitPrice: number;
};
type CartContextValue = {
  cart: CartLine[];
  addToCart: (
    item: MenuItem,
    customizations?: Record<string, string>,
    unitPrice?: number,
  ) => void;
  setQuantity: (
    itemId: string,
    quantity: number,
    customizations?: Record<string, string>,
  ) => void;
  removeFromCart: (
    itemId: string,
    customizations?: Record<string, string>,
  ) => void;
  clearCart: () => void;
  total: number;
  count: number;
};
const CartContext = createContext<CartContextValue | null>(null);
const useCart = () => {
  const value = useContext(CartContext);
  if (!value) throw new Error("Cart context missing");
  return value;
};

const naira = (amount: number) => `₦${amount.toLocaleString("en-NG")}`;
const foodImagePath = (
  photoId: string,
  size: "small" | "medium" | "optimized" = "optimized",
) => `${import.meta.env.BASE_URL}images/food-${size}/${photoId}.webp`;
const foodImageSrcSet = (src: string | undefined) => {
  const photoId = src?.match(
    /\/images\/food-optimized\/([a-z0-9-]+)\.webp$/i,
  )?.[1];
  return photoId
    ? `${foodImagePath(photoId, "small")} 480w, ${foodImagePath(photoId, "medium")} 800w, ${src} 1200w`
    : undefined;
};
function FoodImage({
  src,
  sizes = "100vw",
  ...props
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "sizes"> & {
  src: string | undefined;
  sizes?: string;
}) {
  const srcSet = foodImageSrcSet(src);
  return (
    <img
      src={src}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      {...props}
    />
  );
}
const peopleImagePath = (fileName: string) =>
  `${import.meta.env.BASE_URL}images/people/${fileName}`;
const localFoodImage = (image: string | null | undefined) => {
  const photoId = image?.match(
    /^https?:\/\/images\.unsplash\.com\/photo-([a-z0-9-]+)/i,
  )?.[1];
  return photoId ? foodImagePath(photoId) : (image ?? undefined);
};
const sameCustomizations = (
  a: Record<string, string>,
  b: Record<string, string>,
) => JSON.stringify(a) === JSON.stringify(b);
const statusLabels: Record<string, string> = {
  received: "Order received",
  confirmed: "Payment confirmed",
  preparing: "Preparing your food",
  ready: "Ready for pickup / dispatch",
  out_for_delivery: "Out for delivery",
  completed: "Completed",
  cancelled: "Order cancelled",
};
const statuses: OrderStatus[] = [
  "received",
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
  "completed",
];
const cancellableStatuses: OrderStatus[] = ["received", "confirmed"];
type KitchenOrderStatus = Exclude<OrderStatus, "cancelled">;
type KitchenAdminOrderStatus = Exclude<AdminOrderStatus, "cancelled">;
type ActiveOrderReference = { orderId: string; phone: string };
const ACTIVE_ORDER_STORAGE_KEY = "debite.active-order.v1";
const ORDER_IDEMPOTENCY_STORAGE_KEY = "debite.order-request.v1";
const MENU_QUERY_STALE_TIME_MS = 30_000;
let volatileOrderIdempotencyRequest: {
  key: string;
  fingerprint: string;
} | null = null;
const pendingOrderIdempotencyRequests = new Map<string, Promise<string>>();
const MENU_PREVIEW: MenuItem[] = [
  {
    id: "vegetable-samosa-platter",
    name: "Vegetable Samosa Platter",
    category: "Starters",
    description:
      "Crisp pastry parcels served with bright herb and chilli dips.",
    price: 1800,
    image:
      "https://images.unsplash.com/photo-1601050690117-94f5f6fa8bd7?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: true,
  },
  {
    id: "suya",
    name: "Chargrilled Steak Plate",
    category: "Grills",
    description:
      "Sliced chargrilled beef with roasted vegetables and a savoury house glaze.",
    price: 4200,
    image:
      "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: true,
  },
  {
    id: "egusi-soup",
    name: "Crispy Samosas",
    category: "Starters",
    description:
      "Golden pastry triangles with a savoury filling and fresh dipping sauces.",
    price: 5800,
    image:
      "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: true,
  },
  {
    id: "jollof-rice",
    name: "Tomato Rice Bowl",
    category: "Rice & Bowls",
    description:
      "Fragrant rice in a rich tomato base with herbs and your choice of protein.",
    price: 4800,
    image:
      "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=900&q=85",
    options: [],
    available: true,
    featured: true,
  },
];
const queryClient = new QueryClient();

function readActiveOrderReference(): ActiveOrderReference | null {
  try {
    const saved = window.localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
    if (!saved) return null;
    const value: unknown = JSON.parse(saved);
    if (
      typeof value === "object" &&
      value !== null &&
      "orderId" in value &&
      typeof value.orderId === "string" &&
      value.orderId.length > 0 &&
      "phone" in value &&
      typeof value.phone === "string" &&
      value.phone.length > 0
    ) {
      return { orderId: value.orderId, phone: value.phone };
    }
    window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
    console.error("Saved order tracking details are invalid and were removed.");
    return null;
  } catch (error) {
    console.error(
      "Could not read saved order tracking details from this device.",
      error,
    );
    return null;
  }
}

function saveActiveOrderReference(reference: ActiveOrderReference): boolean {
  try {
    window.localStorage.setItem(
      ACTIVE_ORDER_STORAGE_KEY,
      JSON.stringify(reference),
    );
    return true;
  } catch (error) {
    console.error(
      "Could not save order tracking details on this device.",
      error,
    );
    return false;
  }
}

function clearActiveOrderReference(orderId?: string) {
  try {
    const saved = readActiveOrderReference();
    if (orderId && saved && saved.orderId !== orderId) return;
    window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
  } catch (error) {
    console.error(
      "Could not clear saved order tracking details from this device.",
      error,
    );
  }
}

async function getOrderIdempotencyKey(data: OrderInput): Promise<string> {
  const fingerprint = JSON.stringify(data);
  if (volatileOrderIdempotencyRequest?.fingerprint === fingerprint) {
    return volatileOrderIdempotencyRequest.key;
  }
  const pendingRequest = pendingOrderIdempotencyRequests.get(fingerprint);
  if (pendingRequest) return pendingRequest;

  const request = (async () => {
    let storageFingerprint: string;
    try {
      const digest = await window.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(fingerprint),
      );
      storageFingerprint = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
    } catch {
      throw new Error(
        "Secure checkout retry protection is unavailable. Please try again in a secure browser session.",
      );
    }

    let saved: string | null;
    try {
      saved = window.localStorage.getItem(ORDER_IDEMPOTENCY_STORAGE_KEY);
    } catch {
      throw new Error(
        "This browser cannot save the secure checkout retry key. Enable site storage and try again.",
      );
    }
    if (saved) {
      try {
        const parsed: unknown = JSON.parse(saved);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "fingerprint" in parsed &&
          parsed.fingerprint === storageFingerprint &&
          "key" in parsed &&
          typeof parsed.key === "string" &&
          /^[A-Za-z0-9._:-]{8,128}$/.test(parsed.key)
        ) {
          volatileOrderIdempotencyRequest = { key: parsed.key, fingerprint };
          return parsed.key;
        }
      } catch (error) {
        console.error(
          "Could not read the saved order retry key on this device.",
          error,
        );
      }
    }

    const key = createOrderRequestKey();
    try {
      window.localStorage.setItem(
        ORDER_IDEMPOTENCY_STORAGE_KEY,
        JSON.stringify({ key, fingerprint: storageFingerprint }),
      );
    } catch {
      throw new Error(
        "This browser cannot save the secure checkout retry key. Enable site storage and try again.",
      );
    }
    volatileOrderIdempotencyRequest = { key, fingerprint };
    return key;
  })();
  pendingOrderIdempotencyRequests.set(fingerprint, request);
  try {
    return await request;
  } finally {
    pendingOrderIdempotencyRequests.delete(fingerprint);
  }
}

function createOrderRequestKey(): string {
  if (typeof window.crypto.randomUUID === "function")
    return window.crypto.randomUUID();

  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const value = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

function clearOrderIdempotencyKey(key: string) {
  if (volatileOrderIdempotencyRequest?.key === key)
    volatileOrderIdempotencyRequest = null;
  try {
    const saved = window.localStorage.getItem(ORDER_IDEMPOTENCY_STORAGE_KEY);
    if (!saved) return;
    const parsed: unknown = JSON.parse(saved);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "key" in parsed &&
      parsed.key === key
    ) {
      window.localStorage.removeItem(ORDER_IDEMPOTENCY_STORAGE_KEY);
    }
  } catch (error) {
    console.error(
      "Could not clear the completed order retry key from this device.",
      error,
    );
  }
}

function isTerminalOrderStatus(status: OrderStatus) {
  return status === "completed" || status === "cancelled";
}

function Header() {
  const [open, setOpen] = useState(false);
  const { count } = useCart();
  const [location] = useLocation();
  const links = [
    ["Menu", "/menu"],
    ["Our story", "/about"],
    ["Track order", "/track"],
    ["Contact", "/contact"],
  ];
  return (
    <header className="sticky top-0 z-40 border-b border-[hsl(var(--border)/.8)] bg-[hsl(var(--background)/.92)] backdrop-blur-xl">
      <div className="container-shell flex h-[76px] items-center justify-between gap-5">
        <Link
          href="/"
          data-testid="link-home"
          className="flex items-center gap-2.5 shrink-0 transition-opacity hover:opacity-90"
        >
          <img
            src={logoPath}
            alt="De•Bite"
            className="h-12 w-12 object-contain"
          />
          <span className="hidden text-[17px] font-bold tracking-tight sm:block">
            De<span className="text-[hsl(var(--secondary))]">•</span>Bite
          </span>
        </Link>
        <nav className="hidden items-center gap-7 md:flex">
          {links.map(([label, href]) => {
            const isActive = location === href;
            return (
              <Link
                key={href}
                href={href}
                data-testid={`link-${label.toLowerCase().replaceAll(" ", "-")}`}
                className={`relative text-sm font-semibold transition-colors py-1 ${isActive ? "text-[hsl(var(--accent))] font-bold" : "text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]"}`}
              >
                {label}
                {isActive && (
                  <span className="absolute -bottom-1 left-0 right-0 h-0.5 rounded-full bg-[hsl(var(--accent))]" />
                )}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2">
          <Link
            href="/menu"
            data-testid="link-header-order"
            className="btn-primary hidden sm:inline-flex"
          >
            <Utensils size={16} /> Order food
          </Link>
          <Link
            href="/checkout"
            data-testid="link-cart"
            className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-[hsl(var(--border))] bg-[hsl(var(--card))] transition-transform hover:-translate-y-0.5"
          >
            <ShoppingBag size={19} />
            {count > 0 && (
              <span
                data-testid="text-cart-count"
                className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[hsl(var(--accent))] px-1 text-[10px] font-bold text-white shadow-sm"
              >
                {count}
              </span>
            )}
          </Link>
          <button
            type="button"
            aria-label="Toggle navigation"
            data-testid="button-mobile-menu"
            onClick={() => setOpen(!open)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[hsl(var(--border))] md:hidden"
          >
            {open ? <X size={19} /> : <MenuIcon size={19} />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="border-t border-[hsl(var(--border))] bg-[hsl(var(--background))] px-4 py-4 md:hidden">
          <div className="container-shell flex flex-col gap-1">
            {links.map(([label, href]) => (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                data-testid={`link-mobile-${href.slice(1)}`}
                className={`rounded-xl px-4 py-3 font-semibold transition-colors ${location === href ? "bg-[hsl(var(--primary)/.08)] text-[hsl(var(--accent))] font-bold" : "hover:bg-[hsl(var(--muted))]"}`}
              >
                {label}
              </Link>
            ))}
            <Link
              href="/menu"
              onClick={() => setOpen(false)}
              className="btn-primary mt-2 text-center"
            >
              <Utensils size={16} /> Order food
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="mt-20 bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
      <div className="container-shell grid gap-12 py-14 md:grid-cols-[1.3fr_.8fr_.8fr]">
        <div>
          <img
            src={logoPath}
            alt="De•Bite"
            className="mb-5 h-16 w-16 object-contain"
          />
          <p className="display max-w-sm text-3xl">
            Good food. No fuss.
            <br />
            <span className="text-[hsl(var(--secondary))]">
              Made with care.
            </span>
          </p>
          <p className="mt-5 max-w-xs text-sm leading-6 text-[hsl(var(--primary-foreground)/.66)]">
            Comforting classics and global flavours, prepared fresh and made to
            be shared.
          </p>
        </div>
        <div>
          <p className="eyebrow !text-[hsl(var(--secondary))]">Explore</p>
          <div className="mt-4 flex flex-col gap-3 text-sm text-[hsl(var(--primary-foreground)/.75)]">
            <Link
              href="/menu"
              data-testid="link-footer-menu"
              className="hover:text-[hsl(var(--secondary))]"
            >
              Menu
            </Link>
            <Link
              href="/about"
              data-testid="link-footer-about"
              className="hover:text-[hsl(var(--secondary))]"
            >
              Our story
            </Link>
            <Link
              href="/faq"
              data-testid="link-footer-faq"
              className="hover:text-[hsl(var(--secondary))]"
            >
              FAQs
            </Link>
            <Link
              href="/track"
              data-testid="link-footer-track"
              className="hover:text-[hsl(var(--secondary))]"
            >
              Track order
            </Link>
          </div>
        </div>
        <div>
          <p className="eyebrow !text-[hsl(var(--secondary))]">Find us</p>
          <div className="mt-4 space-y-3 text-sm text-[hsl(var(--primary-foreground)/.75)]">
            <p className="flex gap-2">
              <MapPin
                size={16}
                className="mt-0.5 shrink-0 text-[hsl(var(--secondary))]"
              />{" "}
              Lagos, Nigeria
            </p>
            <p className="flex gap-2">
              <Clock3
                size={16}
                className="mt-0.5 shrink-0 text-[hsl(var(--secondary))]"
              />{" "}
              Mon–Sat · 10:00–21:00
              <br />
              Sun · 12:00–20:00
            </p>
            <a
              href="tel:08124379140"
              data-testid="link-footer-phone"
              className="flex gap-2 hover:text-[hsl(var(--secondary))]"
            >
              <Phone size={16} className="text-[hsl(var(--secondary))]" /> 0812
              437 9140
            </a>
          </div>
        </div>
      </div>
      <div className="container-shell flex flex-col justify-between gap-3 border-t border-[hsl(var(--primary-foreground)/.13)] py-5 text-xs text-[hsl(var(--primary-foreground)/.48)] sm:flex-row">
        <span>© 2024 De•Bite Kitchen. Made with care.</span>
        <div className="flex gap-5">
          <Link href="/privacy" data-testid="link-footer-privacy">
            Privacy
          </Link>
          <Link href="/terms" data-testid="link-footer-terms">
            Terms
          </Link>
          <a
            href="https://instagram.com"
            data-testid="link-instagram"
            className="flex items-center gap-1"
          >
            <Instagram size={14} /> Instagram
          </a>
        </div>
      </div>
    </footer>
  );
}

function WhatsAppFloat() {
  return (
    <a
      href="https://wa.me/2348124379140"
      target="_blank"
      rel="noreferrer"
      aria-label="Chat with us on WhatsApp"
      title="Chat with us"
      data-testid="link-floating-whatsapp"
      className="whatsapp-float"
    >
      <MessageCircle size={24} strokeWidth={2.2} />
    </a>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="noise min-h-[100dvh]">
      <Header />
      {children}
      <Footer />
      <WhatsAppFloat />
    </div>
  );
}
function SectionTitle({
  eyebrow,
  title,
  copy,
  action,
}: {
  eyebrow: string;
  title: string;
  copy?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-title mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="eyebrow mb-3">{eyebrow}</p>
        <h2 className="display text-4xl leading-[.98] sm:text-5xl">{title}</h2>
        {copy && (
          <p className="mt-4 max-w-xl text-[hsl(var(--muted-foreground))]">
            {copy}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
function PageIntro({
  eyebrow,
  title,
  copy,
}: {
  eyebrow: string;
  title: ReactNode;
  copy: string;
}) {
  return (
    <section className="page-intro container-shell pt-14 sm:pt-20">
      <p className="eyebrow mb-4">{eyebrow}</p>
      <h1 className="display max-w-3xl text-5xl leading-[.95] sm:text-7xl">
        {title}
      </h1>
      <p className="mt-5 max-w-xl text-base leading-7 text-[hsl(var(--muted-foreground))]">
        {copy}
      </p>
    </section>
  );
}
function LoadingBlocks() {
  return (
    <div className="stagger-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {[1, 2, 3].map((i) => (
        <div
          key={i}
          className="overflow-hidden rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))]"
        >
          <div className="skeleton aspect-[1.35] w-full" />
          <div className="space-y-3 p-5">
            <div className="skeleton h-5 w-2/3 rounded" />
            <div className="skeleton h-4 w-full rounded" />
            <div className="skeleton h-10 w-1/3 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
function EmptyMessage({
  title,
  copy,
  action,
}: {
  title: string;
  copy: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state rounded-2xl border border-dashed border-[hsl(var(--border))] bg-[hsl(var(--card)/.5)] px-6 py-14 text-center">
      <Soup className="mx-auto mb-4 text-[hsl(var(--secondary))]" size={30} />
      <h3 className="display text-2xl">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[hsl(var(--muted-foreground))]">
        {copy}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const HERO_SLIDES = [
  {
    url: foodImagePath("1544025162-d76694265947"),
    alt: "A chargrilled steak platter with roasted vegetables",
    title: "Fire-Grilled Favourites",
  },
  {
    url: foodImagePath("1512058564366-18510be2db19"),
    alt: "A colourful rice dish with vegetables and herbs",
    title: "Colourful Bowls & Bright Flavours",
  },
  {
    url: foodImagePath("1603133872878-684f208fb84b"),
    alt: "De•Bite wok-tossed vegetable fried rice with fresh ingredients",
    title: "Wok-Fried Classics",
  },
  {
    url: foodImagePath("1601050690117-94f5f6fa8bd7"),
    alt: "De•Bite golden crispy samosa platter and herb dips",
    title: "Crispy Bites to Share",
  },
];

function HeroSection() {
  const [activeSlide, setActiveSlide] = useState(0);

  return (
    <section className="relative overflow-hidden bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
      <div className="absolute inset-0 bg-gradient-to-r from-[hsl(var(--primary)/.96)] via-[hsl(var(--primary)/.86)] to-[hsl(var(--primary)/.68)] pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-t from-[hsl(var(--primary))] via-transparent to-[hsl(var(--primary)/.6)] pointer-events-none" />
      <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[hsl(var(--secondary)/.2)] blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-1/3 h-48 w-48 rounded-full bg-[hsl(var(--accent)/.22)] blur-3xl pointer-events-none" />

      <div className="container-shell relative z-10 grid min-h-[590px] items-center gap-10 py-12 md:grid-cols-[1fr_.78fr] md:py-16">
        <div className="relative z-10 animate-rise">
          <p className="eyebrow !text-[hsl(var(--secondary))]">
            Good food, from every corner
          </p>
          <h1 className="display mt-5 max-w-2xl text-6xl leading-[.91] sm:text-8xl">
            Good food
            <br />
            <span className="text-[hsl(var(--secondary))]">
              knows no borders.
            </span>
          </h1>
          <p className="mt-6 max-w-md text-base leading-7 text-[hsl(var(--primary-foreground)/.78)]">
            Explore comforting classics and globally inspired favourites,
            freshly made for your table.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/menu"
              data-testid="link-hero-order"
              className="btn-primary"
            >
              <Utensils size={17} /> See the menu <ArrowRight size={16} />
            </Link>
            <Link
              href="/about"
              data-testid="link-hero-story"
              className="inline-flex items-center gap-2 rounded-full border border-[hsl(var(--primary-foreground)/.3)] px-5 py-3 font-semibold transition-colors hover:border-[hsl(var(--secondary))] hover:text-[hsl(var(--secondary))]"
            >
              Why De•Bite?
            </Link>
          </div>
          <div className="mt-12 flex flex-wrap items-center gap-6 text-xs text-[hsl(var(--primary-foreground)/.72)]">
            <span className="flex items-center gap-2">
              <Zap size={15} className="text-[hsl(var(--secondary))]" /> Fast,
              reliable delivery
            </span>
            <span className="hidden sm:flex items-center gap-2">
              <ShieldCheck size={15} className="text-[hsl(var(--secondary))]" />{" "}
              Payment on WhatsApp
            </span>
            <div className="flex items-center gap-2 rounded-full bg-[hsl(var(--primary)/.65)] px-3 py-1.5 backdrop-blur-md border border-[hsl(var(--primary-foreground)/.15)] text-[11px]">
              <span className="mono font-bold text-[hsl(var(--secondary))]">
                0{activeSlide + 1} / 0{HERO_SLIDES.length}
              </span>
              <span className="text-[hsl(var(--primary-foreground)/.35)]">
                |
              </span>
              <span className="text-[hsl(var(--primary-foreground)/.85)] hidden sm:inline">
                Choose a flavour
              </span>
              <div className="flex gap-1.5 ml-1">
                {HERO_SLIDES.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Slide ${i + 1}`}
                    aria-pressed={i === activeSlide}
                    onClick={() => setActiveSlide(i)}
                    className={`h-1.5 rounded-full transition-all ${i === activeSlide ? "w-4 bg-[hsl(var(--secondary))]" : "w-1.5 bg-[hsl(var(--primary-foreground)/.35)]"}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="hero-art relative mx-auto flex max-w-[420px] items-center justify-center">
          <div className="hero-ring hero-ring-outer" aria-hidden="true" />
          <div className="hero-ring hero-ring-inner" aria-hidden="true" />
          <div
            className="hero-food-stack"
            role="group"
            aria-label="Featured dishes"
          >
            <div className="hero-food-stack-heading">
              <p className="eyebrow !text-[hsl(var(--secondary))]">
                A world of flavour
              </p>
              <p>Pick a card to explore</p>
            </div>
            {HERO_SLIDES.map((slide, index) => (
              <button
                key={slide.url}
                type="button"
                aria-pressed={index === activeSlide}
                aria-label={`Feature ${slide.title}`}
                onClick={() => setActiveSlide(index)}
                className={`hero-food-card ${index === activeSlide ? "is-active" : ""}`}
              >
                <span className="hero-food-card-image">
                  <FoodImage
                    src={slide.url}
                    sizes="(min-width: 768px) 40vw, 80vw"
                    alt=""
                    loading={index === 0 ? "eager" : "lazy"}
                    decoding="async"
                    fetchPriority={index === 0 ? "high" : "low"}
                  />
                </span>
                <span className="hero-food-card-shade" aria-hidden="true" />
                <span className="hero-food-card-number">
                  FLAVOUR 0{index + 1}
                </span>
                <span className="hero-food-card-copy">
                  <span className="display hero-food-card-title">
                    {slide.title}
                  </span>
                  <ArrowRight
                    className="hero-food-card-arrow"
                    size={18}
                    aria-hidden="true"
                  />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="container-shell relative z-10 border-t border-[hsl(var(--primary-foreground)/.13)] py-4">
        <div className="flex items-center justify-between text-xs text-[hsl(var(--primary-foreground)/.6)]">
          <span>Fresh. Bold. Delivered.</span>
          <span className="hidden sm:block">
            Made with Care. Served with Pride.
          </span>
          <span className="mono">FLAVOURS TO SHARE · EST. 2024</span>
        </div>
      </div>
    </section>
  );
}

function HowItWorksSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const steps = [
    {
      title: "Pick Your Meal",
      kicker: "A good meal starts here",
      description:
        "Browse grills, rice bowls and starters, then choose the portion that feels right.",
      details: ["Explore the menu", "Make it yours"],
      image: "pick-your-meal.png",
      alt: "De-Bite illustration: pick your meal from the menu",
    },
    {
      title: "Place Your Order",
      kicker: "A few taps from dinner",
      description:
        "Review your basket, add your delivery details and send your order to the De-Bite team on WhatsApp.",
      details: ["Review your basket", "Send on WhatsApp"],
      image: "place-your-order.png",
      alt: "De-Bite illustration: place your order through the platform",
    },
    {
      title: "Cooked Fresh",
      kicker: "The kitchen takes it from here",
      description:
        "Your meal is prepared fresh and packed with care by the De-Bite kitchen.",
      details: ["Prepared fresh", "Packed with care"],
      image: "cooked-fresh.png",
      alt: "De-Bite illustration: your meal is cooked fresh",
    },
    {
      title: "Enjoy Your Food",
      kicker: "The best part",
      description:
        "Choose delivery or pickup, then use your order ID to keep up with your order.",
      details: ["Delivery or pickup", "Track with your order ID"],
      image: "enjoy-your-food.png",
      alt: "De-Bite illustration: enjoy your freshly delivered meal",
    },
  ];
  const positions = ["one", "two", "three", "four"];

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    let frame = 0;
    const updateJourney = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const bounds = section.getBoundingClientRect();
        const progress = Math.max(
          0,
          Math.min(
            1,
            (window.innerHeight - bounds.top) /
              (bounds.height + window.innerHeight),
          ),
        );
        const midpoint = window.innerHeight / 2;
        const stepElements =
          section.querySelectorAll<HTMLElement>(".journey-step");
        let nearestStep = 0;
        let nearestDistance = Number.POSITIVE_INFINITY;

        stepElements.forEach((step, index) => {
          const stepBounds = step.getBoundingClientRect();
          const distance = Math.abs(
            stepBounds.top + stepBounds.height / 2 - midpoint,
          );
          if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestStep = index;
          }
        });

        setScrollProgress(Math.round(progress * 1000) / 1000);
        setActiveStep((current) =>
          current === nearestStep ? current : nearestStep,
        );
      });
    };

    window.addEventListener("scroll", updateJourney, { passive: true });
    window.addEventListener("resize", updateJourney);
    updateJourney();
    return () => {
      window.removeEventListener("scroll", updateJourney);
      window.removeEventListener("resize", updateJourney);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const connectorProgress = (segment: number) =>
    Math.max(0, Math.min(1, scrollProgress * 3 - segment));

  return (
    <section
      ref={sectionRef}
      data-reveal
      className="container-shell journey-section border-t border-[hsl(var(--border)/.7)] py-20"
    >
      <SectionTitle
        eyebrow="The De-Bite journey"
        title="From craving to first bite."
        copy="Your next De-Bite favourite is just four feel-good steps away."
      />
      <div className="journey-progress" aria-label="Your order journey">
        <span className="journey-progress-caption">
          YOUR ORDER, STEP BY STEP
        </span>
        <div
          className="journey-progress-track"
          role="progressbar"
          aria-label="Journey scroll progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scrollProgress * 100)}
          aria-valuetext={`Step ${activeStep + 1} of ${steps.length}`}
        >
          <span style={{ transform: `scaleX(${scrollProgress})` }} />
        </div>
        <span className="journey-progress-step">
          STEP {String(activeStep + 1).padStart(2, "0")} <span>/ 04</span>
        </span>
      </div>
      <div className="journey-flow">
        <svg
          className="journey-connectors"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="journey-arrow-yellow"
              markerWidth="10"
              markerHeight="10"
              refX="8"
              refY="5"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
            <marker
              id="journey-arrow-orange"
              markerWidth="10"
              markerHeight="10"
              refX="8"
              refY="5"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" />
            </marker>
          </defs>
          <g className="journey-connectors-wide">
            <path
              className="journey-connector journey-connector-yellow"
              d="M 460 140 C 490 190, 510 310, 540 360"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(0)}
              markerEnd={
                scrollProgress >= 1 / 3
                  ? "url(#journey-arrow-yellow)"
                  : undefined
              }
            />
            <path
              className="journey-connector journey-connector-orange"
              d="M 540 390 C 510 440, 490 560, 460 610"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(1)}
              markerEnd={
                scrollProgress >= 2 / 3
                  ? "url(#journey-arrow-orange)"
                  : undefined
              }
            />
            <path
              className="journey-connector journey-connector-yellow"
              d="M 460 640 C 490 690, 510 810, 540 860"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(2)}
              markerEnd={
                scrollProgress >= 1 ? "url(#journey-arrow-yellow)" : undefined
              }
            />
          </g>
          <g className="journey-connectors-compact">
            <path
              className="journey-connector journey-connector-yellow"
              d="M 480 140 C 490 190, 510 310, 520 360"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(0)}
              markerEnd={
                scrollProgress >= 1 / 3
                  ? "url(#journey-arrow-yellow)"
                  : undefined
              }
            />
            <path
              className="journey-connector journey-connector-orange"
              d="M 520 390 C 510 440, 490 560, 480 610"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(1)}
              markerEnd={
                scrollProgress >= 2 / 3
                  ? "url(#journey-arrow-orange)"
                  : undefined
              }
            />
            <path
              className="journey-connector journey-connector-yellow"
              d="M 480 640 C 490 690, 510 810, 520 860"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - connectorProgress(2)}
              markerEnd={
                scrollProgress >= 1 ? "url(#journey-arrow-yellow)" : undefined
              }
            />
          </g>
        </svg>
        <ol className="journey-steps" aria-label="How ordering works">
          {steps.map((step, index) => (
            <li
              key={step.title}
              className={`journey-step journey-step--${positions[index]}`}
              data-reveal
              data-active={activeStep === index}
              data-step-number={String(index + 1).padStart(2, "0")}
              aria-current={activeStep === index ? "step" : undefined}
            >
              <img
                src={`${import.meta.env.BASE_URL}images/how-it-works/${step.image}`}
                alt={step.alt}
                loading="lazy"
                decoding="async"
              />
              <div
                className="journey-step-copy"
                data-step-number={String(index + 1).padStart(2, "0")}
              >
                <span className="journey-step-kicker">{step.kicker}</span>
                <span className="journey-step-number">
                  STEP {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="display text-3xl sm:text-4xl">{step.title}</h3>
                <p>{step.description}</p>
                <div className="journey-step-details">
                  {step.details.map((detail) => (
                    <span key={detail}>{detail}</span>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Home() {
  const menu = useListMenu({
    query: {
      queryKey: getListMenuQueryKey(),
      staleTime: MENU_QUERY_STALE_TIME_MS,
      placeholderData: MENU_PREVIEW,
    },
  });
  const [activeCategory, setActiveCategory] = useState("All");
  const categories = [
    "All",
    "Rice & Bowls",
    "Grills",
    "Pasta & Noodles",
    "Burgers",
    "Pizza & Flatbreads",
  ];

  const items = menu.data ?? MENU_PREVIEW;
  const showingPreview = !menu.data || menu.isPlaceholderData;
  const filtered = items.filter((item) => {
    if (!item.available) return false;
    if (activeCategory === "All") return item.featured;
    return item.category === activeCategory;
  });
  const displayItems =
    filtered.length > 0
      ? filtered.slice(0, 4)
      : items.filter((item) => item.available).slice(0, 4);

  return (
    <Shell>
      <main>
        {/* Upgraded Hero with 4-image rotating background slideshow */}
        <HeroSection />

        {/* Section 1: Browse by Category */}
        <section
          data-reveal
          className="container-shell home-category-section pt-16 pb-6"
        >
          <div className="home-category-panel">
            <div className="home-category-heading">
              <div>
                <p className="eyebrow home-category-eyebrow">
                  Good food, your way
                </p>
                <h2 className="display home-category-title">
                  Browse by category
                </h2>
                <p className="home-category-copy">
                  Find the kind of good you came for, from first bite to last.
                </p>
              </div>
              <Link href="/menu" className="home-category-link">
                View complete menu <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <div
              className="home-category-grid"
              role="group"
              aria-label="Browse menu categories"
            >
              {categories.map((cat, index) => {
                const CategoryIcon =
                  cat === "All"
                    ? Sparkles
                    : cat === "Rice & Bowls"
                      ? Utensils
                      : cat === "Grills"
                        ? Flame
                        : cat === "Pasta & Noodles"
                          ? Coffee
                          : cat === "Burgers"
                            ? Soup
                            : Flame;
                return (
                  <button
                    type="button"
                    key={cat}
                    onClick={() => setActiveCategory(cat)}
                    disabled={showingPreview}
                    aria-pressed={activeCategory === cat}
                    className={`home-category-tile ${activeCategory === cat ? "active" : ""}`}
                  >
                    <span className="home-category-tile-top">
                      <span className="home-category-icon">
                        <CategoryIcon size={20} strokeWidth={1.8} />
                      </span>
                      <span className="home-category-index" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                    </span>
                    <span className="home-category-name">{cat}</span>
                    <ArrowRight
                      className="home-category-arrow"
                      size={16}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 2: Featured Dishes */}
        <section
          data-reveal
          className="container-shell home-featured-section pb-20 pt-8"
        >
          <div className="home-featured-heading">
            <div>
              <p className="eyebrow mb-3">
                {activeCategory === "All"
                  ? "A little taste of everything"
                  : `A little taste of ${activeCategory.toLowerCase()}`}
              </p>
              <h2 className="display home-featured-title">
                Made for the <span>craving.</span>
              </h2>
              <p className="home-featured-copy">
                From vibrant bowls and fire-grilled plates to pasta, burgers and
                shareable bites.
              </p>
            </div>
            <Link
              href="/menu"
              data-testid="link-featured-menu"
              className="home-featured-link"
            >
              Browse full menu <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          {showingPreview && (
            <p
              role="status"
              className="mb-5 text-sm text-[hsl(var(--muted-foreground))]"
            >
              {menu.isError
                ? "Live menu unavailable. Showing a preview; ordering will be ready when the menu reconnects."
                : "Showing a quick preview while we check current prices and availability."}
              {menu.isError && (
                <button
                  type="button"
                  onClick={() => menu.refetch()}
                  className="ml-2 font-bold text-[hsl(var(--accent))] underline"
                >
                  Try again
                </button>
              )}
            </p>
          )}
          {menu.isLoading ? (
            <LoadingBlocks />
          ) : displayItems.length ? (
            <div className="stagger-grid home-featured-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {displayItems.map((item) => (
                <MenuCard
                  key={item.id}
                  item={item}
                  compact
                  preview={showingPreview}
                />
              ))}
            </div>
          ) : (
            <EmptyMessage
              title="The kitchen is warming up."
              copy={
                menu.isError
                  ? "Our menu is taking a moment to connect. Try again soon or reach us on WhatsApp."
                  : "Featured dishes will appear here when the kitchen has its first service."
              }
              action={
                menu.isError ? (
                  <button
                    type="button"
                    data-testid="button-retry-home-menu"
                    onClick={() => menu.refetch()}
                    className="btn-ink"
                  >
                    <RefreshCw size={15} /> Try again
                  </button>
                ) : undefined
              }
            />
          )}
        </section>

        <HowItWorksSection />

        {/* Section 4: The De•Bite Standard */}
        <section
          data-reveal
          className="promise-section border-y border-[hsl(var(--border)/.7)] bg-[hsl(var(--muted)/.55)] py-20"
        >
          <div className="container-shell">
            <div className="promise-heading">
              <div>
                <p className="eyebrow mb-3">Why choose De•Bite?</p>
                <h2 className="display text-4xl sm:text-6xl">
                  Comfort,{" "}
                  <span className="text-[hsl(var(--accent))]">considered.</span>
                </h2>
              </div>
              <p className="max-w-xl text-sm leading-7 text-[hsl(var(--muted-foreground))] sm:text-base">
                Thoughtful from kitchen to doorstep: freshly prepared meals,
                careful packing, clear delivery pricing, and order tracking you
                can follow.
              </p>
            </div>
            <div className="promise-grid mt-10">
              <PromiseCard
                image={`${import.meta.env.BASE_URL}images/promises/delivery-handoff.jpg`}
                alt="A De-Bite delivery order on its way to a customer"
                label="From kitchen to door"
                title="Delivered reliably"
                copy="Flat ₦1,000 delivery, free over ₦15,000. Real-time tracking from kitchen to your door."
              />
              <PromiseCard
                image={`${import.meta.env.BASE_URL}images/promises/made-with-care.jpg`}
                alt="A De-Bite meal being prepared with care"
                label="Thoughtful preparation"
                title="Made with care"
                copy="Every dish is prepared, finished and packed by people who care about the details."
              />
              <PromiseCard
                image={`${import.meta.env.BASE_URL}images/promises/packed-with-pride.jpg`}
                alt="A freshly prepared De-Bite meal, carefully packed for delivery"
                label="The little details"
                title="Packed with pride"
                copy="Thermal-sealed packaging that keeps food fresh, hot, and spill-free. No sad takeaway boxes."
              />
              <PromiseCard
                image={`${import.meta.env.BASE_URL}images/promises/family-meal.jpg`}
                alt="A De-Bite meal made to be enjoyed around the table"
                label="Made to satisfy"
                title="Always worth it"
                copy="Fresh ingredients, generous portions and zero shortcuts where flavour is concerned."
              />
            </div>
            <div className="promise-cta mt-8">
              <FoodImage
                src={foodImagePath("1512621776951-a57141f2eefd")}
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                className="promise-cta-image"
              />
              <div className="promise-cta-copy">
                <p className="eyebrow !text-[hsl(var(--secondary))]">
                  From our kitchen to yours
                </p>
                <h3 className="display mt-2 text-3xl sm:text-4xl">
                  Ready to find your new favourite?
                </h3>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[hsl(var(--primary-foreground)/.72)]">
                  Browse the menu, choose pickup or delivery, and keep up with
                  your order from kitchen to doorstep.
                </p>
              </div>
              <Link
                href="/menu"
                data-testid="link-promise-menu"
                className="btn-primary promise-cta-link"
              >
                <Utensils size={16} /> Explore the menu <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </section>

        {/* Section 5: Customer Reviews / Testimonials */}
        <section data-reveal className="container-shell py-20">
          <SectionTitle
            eyebrow="Good food brings us together"
            title="What our customers say."
            copy="A few kind words from people who love a generous plate and a little extra care."
          />
          <div className="grid gap-6 md:grid-cols-3">
            <article className="testimonial-card">
              <div className="testimonial-photo">
                <img
                  src={peopleImagePath("testimonial-chioma.jpg")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <span>Dinner done right</span>
              </div>
              <div className="testimonial-card-body">
                <div className="mb-3 flex items-center gap-1 text-[hsl(var(--secondary))]">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={15} fill="currentColor" />
                  ))}
                </div>
                <p className="text-sm leading-7 text-[hsl(var(--foreground)/.85)] italic">
                  “The chargrilled steak arrived beautifully hot, and the
                  thoughtful packaging kept everything perfect. The flavours
                  were incredible.”
                </p>
                <div className="testimonial-attribution mt-auto flex items-center justify-between border-t border-[hsl(var(--border)/.6)] pt-4">
                  <span className="text-sm font-bold">Alice Morgan</span>
                  <span className="text-xs text-[hsl(var(--muted-foreground))]">
                    Dinner at home
                  </span>
                </div>
              </div>
            </article>
            <article className="testimonial-card">
              <div className="testimonial-photo">
                <img
                  src={peopleImagePath("testimonial-babatunde.jpg")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <span>Fast, easy ordering</span>
              </div>
              <div className="testimonial-card-body">
                <div className="mb-3 flex items-center gap-1 text-[hsl(var(--secondary))]">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={15} fill="currentColor" />
                  ))}
                </div>
                <p className="text-sm leading-7 text-[hsl(var(--foreground)/.85)] italic">
                  “Ordering was effortless, delivery was right on time, and the
                  seasoning was spot on. I’ll definitely be back for another
                  bowl.”
                </p>
                <div className="testimonial-attribution mt-auto flex items-center justify-between border-t border-[hsl(var(--border)/.6)] pt-4">
                  <span className="text-sm font-bold">Daniel Parker</span>
                  <span className="text-xs text-[hsl(var(--muted-foreground))]">
                    Lunch break
                  </span>
                </div>
              </div>
            </article>
            <article className="testimonial-card">
              <div className="testimonial-photo">
                <img
                  src={peopleImagePath("testimonial-stephanie.jpg")}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
                <span>Friday office favourite</span>
              </div>
              <div className="testimonial-card-body">
                <div className="mb-3 flex items-center gap-1 text-[hsl(var(--secondary))]">
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} size={15} fill="currentColor" />
                  ))}
                </div>
                <p className="text-sm leading-7 text-[hsl(var(--foreground)/.85)] italic">
                  “Generous portions, tender meat and zero shortcuts. The crispy
                  samosas and fried rice are our team's go-to for Friday office
                  lunch.”
                </p>
                <div className="testimonial-attribution mt-auto flex items-center justify-between border-t border-[hsl(var(--border)/.6)] pt-4">
                  <span className="text-sm font-bold">Sophie Bennett</span>
                  <span className="text-xs text-[hsl(var(--muted-foreground))]">
                    Friday gathering
                  </span>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* Section 6: Catering & Group Orders Promotional Banner */}
        <section data-reveal className="container-shell pb-20">
          <div className="relative overflow-hidden rounded-[2.5rem] bg-[hsl(var(--primary))] p-8 text-[hsl(var(--primary-foreground))] shadow-[var(--shadow-md)] sm:p-14">
            <FoodImage
              src={foodImagePath("1544025162-d76694265947")}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-25"
            />
            <div className="absolute inset-0 bg-gradient-to-br from-[hsl(var(--primary)/.94)] to-[hsl(var(--primary)/.78)]" />
            <div className="absolute -right-16 -bottom-16 w-80 h-80 rounded-full bg-[hsl(var(--secondary)/.18)] blur-3xl pointer-events-none" />
            <div className="relative z-10 grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <p className="eyebrow !text-[hsl(var(--secondary))]">
                  Office catering & weekend feasts
                </p>
                <h2 className="display mt-3 text-4xl sm:text-5xl max-w-2xl leading-[.95]">
                  Feeding a team or hosting friends?
                  <br />
                  <span className="text-[hsl(var(--secondary))]">
                    We make group dining effortless.
                  </span>
                </h2>
                <p className="mt-4 max-w-xl text-sm sm:text-base leading-7 text-[hsl(var(--primary-foreground)/.75)]">
                  Order custom platters, family trays, and corporate lunches
                  ahead of time with priority kitchen scheduling and dedicated
                  WhatsApp support.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <a
                  href="https://wa.me/2348124379140?text=Hello%20De•Bite%20👋%20I%20would%20like%20to%20inquire%20about%20a%20group%20or%20catering%20order."
                  target="_blank"
                  rel="noreferrer"
                  className="btn-primary"
                >
                  <MessageCircle size={17} /> Inquire for catering
                </a>
                <Link
                  href="/menu"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-[hsl(var(--primary-foreground)/.3)] px-6 py-3 font-semibold transition-colors hover:border-[hsl(var(--secondary))] hover:text-[hsl(var(--secondary))]"
                >
                  Explore menu <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Preserved dinner plans CTA */}
        <section data-reveal className="container-shell pb-20">
          <div className="dinner-cta">
            <FoodImage
              src={foodImagePath("1555939594-58d7cb561ad1")}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              className="dinner-cta-image"
            />
            <div className="dinner-cta-copy">
              <div>
                <p className="eyebrow !text-[hsl(var(--primary))]">
                  Dinner plans, sorted
                </p>
                <h2 className="display mt-3 max-w-2xl text-5xl leading-[.95] sm:text-6xl">
                  Come hungry.
                  <br />
                  Leave it to us.
                </h2>
              </div>
              <Link
                href="/menu"
                data-testid="link-cta-order"
                className="btn-ink bg-[hsl(var(--primary))]"
              >
                <ShoppingBag size={17} /> Start an order{" "}
                <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </section>
      </main>
    </Shell>
  );
}

function Value({
  icon,
  title,
  copy,
}: {
  icon: ReactNode;
  title: string;
  copy: string;
}) {
  return (
    <article className="value-card">
      <div className="value-card-content">
        <div className="value-card-icon mb-4">{icon}</div>
        <h3 className="font-bold">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-[hsl(var(--muted-foreground))]">
          {copy}
        </p>
      </div>
    </article>
  );
}

function PromiseCard({
  image,
  alt,
  label,
  title,
  copy,
}: {
  image: string;
  alt: string;
  label: string;
  title: string;
  copy: string;
}) {
  return (
    <article className="promise-card" data-reveal>
      <FoodImage
        src={image}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="promise-card-image"
      />
      <div className="promise-card-overlay" aria-hidden="true" />
      <div className="promise-card-content">
        <p className="promise-card-label">{label}</p>
        <h3 className="display">{title}</h3>
        <p>{copy}</p>
      </div>
    </article>
  );
}

function MenuCard({
  item,
  compact = false,
  preview = false,
}: {
  item: MenuItem;
  compact?: boolean;
  preview?: boolean;
}) {
  const { addToCart } = useCart();
  const [customizing, setCustomizing] = useState(false);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [justAdded, setJustAdded] = useState(false);
  const image = localFoodImage(item.image);

  const adjustment = Object.entries(selected).reduce(
    (sum, [label, value]) =>
      sum +
      (item.options.find((option) => option.label === label)?.prices[value] ??
        0),
    0,
  );
  const add = () => {
    addToCart(item, selected, item.price + adjustment);
    setCustomizing(false);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1500);
  };

  return (
    <article
      data-testid={`card-menu-item-${item.id}`}
      className="menu-card group"
    >
      <div
        className={`menu-card-media relative overflow-hidden bg-[hsl(var(--muted))] ${compact ? "aspect-[1.08]" : "aspect-[1.2]"}`}
      >
        {item.image ? (
          <FoodImage
            src={image}
            sizes="(min-width: 1024px) 32vw, (min-width: 640px) 48vw, 100vw"
            alt={item.name}
            loading="lazy"
            decoding="async"
            className="menu-image h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Soup size={42} className="text-[hsl(var(--secondary))]" />
          </div>
        )}
        {item.image && <div className="menu-image-shade" aria-hidden="true" />}
        <div className="menu-card-badges">
          <span className="menu-category-badge">{item.category}</span>
          {item.available && !preview && (
            <span className="menu-availability-badge">
              <span /> Available
            </span>
          )}
        </div>
        {!item.available && !preview && (
          <span className="menu-unavailable-overlay">Sold out for now</span>
        )}
      </div>
      <div className="menu-card-body p-4 sm:p-5">
        <div className="menu-card-heading">
          <h3 className="display min-w-0 text-xl leading-tight">{item.name}</h3>
          <span
            data-testid={`text-price-${item.id}`}
            className="menu-price mono shrink-0"
          >
            {naira(item.price + adjustment)}
          </span>
        </div>
        <p className="menu-description mt-2 line-clamp-2 text-sm leading-5 text-[hsl(var(--muted-foreground))]">
          {item.description}
        </p>
        {customizing && item.options.length > 0 && (
          <div className="customize-panel mt-4 space-y-3 rounded-xl bg-[hsl(var(--muted)/.65)] p-3">
            {item.options.map((option) => (
              <label key={option.label} className="block text-xs font-bold">
                {option.label}
                <select
                  data-testid={`select-option-${item.id}-${option.label}`}
                  value={selected[option.label] ?? ""}
                  onChange={(e) =>
                    setSelected((old) => ({
                      ...old,
                      [option.label]: e.target.value,
                    }))
                  }
                  className="input-field mt-1 !rounded-lg !py-2 text-xs"
                >
                  <option value="">Choose one</option>
                  {option.values.map((value) => (
                    <option key={value} value={value}>
                      {value}
                      {option.prices[value]
                        ? ` (+${naira(option.prices[value])})`
                        : ""}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        <button
          type="button"
          data-testid={`button-add-${item.id}`}
          disabled={preview || !item.available}
          onClick={() =>
            item.options.length > 0 && !customizing
              ? setCustomizing(true)
              : add()
          }
          className={`menu-add-button group/add mt-5 flex w-full items-center justify-between gap-3 rounded-full px-4 py-3 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${justAdded ? "menu-add-button-added" : ""}`}
        >
          <span className="flex items-center gap-2">
            {preview ? (
              <>
                <RefreshCw size={16} className="animate-spin" /> Checking live
                menu...
              </>
            ) : !item.available ? (
              <>
                <X size={16} /> Currently unavailable
              </>
            ) : justAdded ? (
              <>
                <Check size={16} /> Added to order!
              </>
            ) : customizing ? (
              <>
                <Plus size={16} /> Add with choices
              </>
            ) : (
              <>
                <Plus size={16} />{" "}
                {item.options.length ? "Customise & add" : "Add to order"}
              </>
            )}
          </span>
          {item.available && !preview && !justAdded && (
            <ArrowRight size={16} aria-hidden="true" />
          )}
        </button>
      </div>
    </article>
  );
}

function MenuPage() {
  const menu = useListMenu({
    query: {
      queryKey: getListMenuQueryKey(),
      staleTime: MENU_QUERY_STALE_TIME_MS,
      placeholderData: MENU_PREVIEW,
    },
  });
  const [active, setActive] = useState("All");
  const [search, setSearch] = useState("");
  const [visibleCount, setVisibleCount] = useState(4);
  const menuItems = menu.data ?? MENU_PREVIEW;
  const showingPreview = !menu.data || menu.isPlaceholderData;
  const categories = [
    "All",
    ...new Set(menuItems.map((item) => item.category)),
  ];
  const filteredItems = menuItems.filter(
    (item) =>
      (active === "All" || item.category === active) &&
      item.name.toLowerCase().includes(search.toLowerCase()),
  );
  const items = filteredItems.slice(0, visibleCount);

  return (
    <Shell>
      <main>
        <section className="page-intro container-shell menu-page-intro">
          <div className="menu-page-intro-copy">
            <p className="eyebrow menu-page-eyebrow">The menu</p>
            <h1 className="display menu-page-title">
              Proper food.
              <br />
              <span>No shortcuts.</span>
            </h1>
            <p className="menu-page-copy">
              A flavour-first menu of comforting classics and global favourites,
              from fresh bowls and pasta to burgers and fire-grilled plates.
            </p>
            <a href="#menu-results" className="menu-page-link">
              Explore the menu <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
          <div className="menu-hero-orbit" aria-hidden="true">
            <FoodImage
              src={foodImagePath("1525351484163-7529414344d8")}
              sizes="(min-width: 768px) 40vw, 85vw"
              alt=""
              loading="eager"
              decoding="async"
              fetchPriority="high"
              className="menu-hero-image"
            />
            <div className="menu-hero-seal">
              <Utensils size={38} strokeWidth={1.4} />
              <span>Made with care</span>
            </div>
            <span className="menu-hero-orbit-dot" />
          </div>
        </section>
        <section
          data-reveal
          className="container-shell menu-page-content pb-20 pt-12"
        >
          <div className="menu-toolbar">
            <div
              className="menu-filter-list"
              role="group"
              aria-label="Filter menu categories"
            >
              {categories.map((category) => (
                <button
                  type="button"
                  key={category}
                  data-testid={`button-category-${category.toLowerCase().replaceAll(" ", "-")}`}
                  onClick={() => {
                    setActive(category);
                    setVisibleCount(4);
                  }}
                  disabled={showingPreview}
                  aria-pressed={active === category}
                  className={`menu-filter-chip ${active === category ? "active" : ""}`}
                >
                  {category}
                </button>
              ))}
            </div>
            <div
              className="menu-search"
              role="search"
              aria-label="Search the menu"
            >
              <Search
                size={18}
                className="menu-search-icon"
                aria-hidden="true"
              />
              <input
                type="text"
                inputMode="search"
                autoComplete="off"
                aria-label="Search menu items"
                data-testid="input-menu-search"
                value={search}
                disabled={showingPreview}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setVisibleCount(4);
                }}
                placeholder="Search dishes"
                className="menu-search-input"
              />
              {search && (
                <button
                  type="button"
                  data-testid="button-clear-menu-search"
                  disabled={showingPreview}
                  onClick={() => {
                    setSearch("");
                    setVisibleCount(4);
                  }}
                  aria-label="Clear menu search"
                  className="menu-search-clear"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {showingPreview && (
            <div
              role="status"
              className="mb-5 flex flex-wrap items-center gap-3 text-sm text-[hsl(var(--muted-foreground))]"
            >
              <span>
                {menu.isError
                  ? "Live menu unavailable. Showing a preview; ordering will be ready when the menu reconnects."
                  : "Showing a quick preview while we check current prices and availability."}
              </span>
              {menu.isError && (
                <button
                  type="button"
                  data-testid="button-retry-menu"
                  onClick={() => menu.refetch()}
                  className="font-bold text-[hsl(var(--accent))] underline"
                >
                  <RefreshCw size={14} className="mr-1 inline" /> Try again
                </button>
              )}
            </div>
          )}
          <div id="menu-results" className="menu-results">
            {showingPreview ? (
              <div className="stagger-grid menu-results-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <MenuCard key={item.id} item={item} preview />
                ))}
              </div>
            ) : menu.isLoading ? (
              <LoadingBlocks />
            ) : menu.isError ? (
              <EmptyMessage
                title="The menu took a wrong turn."
                copy="We could not load the kitchen menu. Check your connection and try again."
                action={
                  <button
                    type="button"
                    data-testid="button-retry-menu"
                    onClick={() => menu.refetch()}
                    className="btn-ink"
                  >
                    <RefreshCw size={15} /> Try again
                  </button>
                }
              />
            ) : items.length ? (
              <div className="stagger-grid menu-results-grid grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <MenuCard key={item.id} item={item} />
                ))}
              </div>
            ) : (
              <EmptyMessage
                title="Nothing here yet."
                copy="Try another category or search term. Our kitchen is adding more good things soon."
                action={
                  <button
                    type="button"
                    data-testid="button-clear-menu-filter"
                    onClick={() => {
                      setActive("All");
                      setSearch("");
                      setVisibleCount(4);
                    }}
                    className="btn-primary"
                  >
                    Show everything
                  </button>
                }
              />
            )}
            {!menu.isLoading &&
              !menu.isError &&
              items.length < filteredItems.length && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    data-testid="button-load-more-menu"
                    onClick={() =>
                      setVisibleCount((count) =>
                        Math.min(count + 4, filteredItems.length),
                      )
                    }
                    className="btn-ink"
                  >
                    <ChevronDown size={16} /> Show{" "}
                    {Math.min(4, filteredItems.length - items.length)} more
                    dishes
                  </button>
                </div>
              )}
          </div>
        </section>
      </main>
      <CartDock />
    </Shell>
  );
}

function CartDock() {
  const { count, total } = useCart();
  if (!count) return null;
  return (
    <Link
      href="/checkout"
      data-testid="link-menu-cart-dock"
      className="cart-dock"
    >
      <span className="flex min-w-0 items-center gap-2">
        <ShoppingBag size={18} />
        <span>
          <strong>
            {count} {count === 1 ? "item" : "items"}
          </strong>
          <span className="ml-2 hidden text-xs opacity-70 sm:inline">
            in your order
          </span>
        </span>
      </span>
      <span className="mono">
        {naira(total)} <ArrowRight className="ml-1 inline" size={15} />
      </span>
    </Link>
  );
}

function CheckoutPage() {
  const { cart, total, count, setQuantity, removeFromCart, clearCart } =
    useCart();
  const [orderType, setOrderType] = useState<"delivery" | "pickup">("delivery");
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const createOrder = useMutation({
    mutationFn: ({
      data,
      idempotencyKey,
    }: {
      data: OrderInput;
      idempotencyKey: string;
    }) =>
      createOrderRequest(data, {
        headers: { "Idempotency-Key": idempotencyKey },
      }),
  });
  const { toast } = useToast();
  const [sentOrder, setSentOrder] = useState<Order | null>(null);
  const [trackingReferenceSaved, setTrackingReferenceSaved] = useState(false);
  const deliveryFee = orderType === "pickup" || total >= 15000 ? 0 : 1000;
  const orderTotal = total + deliveryFee;
  const update = (key: keyof typeof form, value: string) =>
    setForm((old) => ({ ...old, [key]: value }));
  const submit = async () => {
    if (
      !form.name.trim() ||
      form.phone.trim().length < 7 ||
      !cart.length ||
      (orderType === "delivery" && !form.address.trim())
    )
      return;
    const data: OrderInput = {
      customerName: form.name.trim(),
      phone: form.phone.trim(),
      orderType,
      address: orderType === "delivery" ? form.address.trim() : null,
      lines: cart.map((line) => ({
        itemId: line.item.id,
        name: line.item.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        customizations: line.customizations,
      })),
      subtotal: total,
      deliveryFee,
      total: orderTotal,
    };
    const idempotencyKey = await getOrderIdempotencyKey(data);
    createOrder.mutate(
      { data, idempotencyKey },
      {
        onSuccess: (order) => {
          clearOrderIdempotencyKey(idempotencyKey);
          setSentOrder(order);
          const savedReference = saveActiveOrderReference({
            orderId: order.id,
            phone: order.phone,
          });
          setTrackingReferenceSaved(savedReference);
          if (!savedReference) {
            toast({
              title: "Order saved",
              description:
                "Keep your order ID and phone number handy; this device could not save your tracking details.",
            });
          }
          clearCart();
          const detailLines = cart.map((line) => {
            const choices = Object.values(line.customizations).join(", ");
            return `• ${line.item.name}${choices ? ` (${choices})` : ""} x${line.quantity} — ${naira(line.unitPrice * line.quantity)}`;
          });
          const adminUrl = new URL("/admin", window.location.origin).href;
          const trackUrl = new URL("/track", window.location.origin).href;
          const text = [
            "Hello De•Bite 👋",
            "",
            "I would like to place an order:",
            "",
            `*Order ID:* ${order.id}`,
            "",
            "*Order Details:*",
            ...detailLines,
            "",
            `*Subtotal:* ${naira(order.subtotal)}`,
            `*Delivery Fee:* ${order.deliveryFee ? naira(order.deliveryFee) : "Free"}`,
            `*Total:* ${naira(order.total)}`,
            "",
            "*Customer Details:*",
            `Name: ${order.customerName}`,
            `Phone: ${order.phone}`,
            `Order Type: ${order.orderType === "delivery" ? "Delivery" : "Pickup"}`,
            ...(order.address ? [`Address: ${order.address}`] : []),
            "",
            `*Admin dashboard:* ${adminUrl}`,
            `Use Order ID ${order.id} and the customer’s phone number to track this order: ${trackUrl}`,
            "",
            "Please confirm my order and send your account details for payment. Thank you!",
          ].join("\n");
          window.open(
            `https://wa.me/2348124379140?text=${encodeURIComponent(text)}`,
            "_blank",
            "noopener,noreferrer",
          );
        },
      },
    );
  };
  if (sentOrder)
    return (
      <Shell>
        <main className="container-shell py-20">
          <div className="checkout-confirmation mx-auto max-w-xl rounded-[2rem] border border-[hsl(var(--border))] bg-[hsl(var(--card))] text-center shadow-[var(--shadow-md)]">
            <FoodImage
              src={foodImagePath("1578985545062-69928b1d9587")}
              alt="A freshly prepared De•Bite meal"
              loading="lazy"
              decoding="async"
            />
            <div className="checkout-confirmation-copy p-8 sm:p-12">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[hsl(var(--secondary)/.22)] text-[hsl(var(--primary))]">
                <BadgeCheck size={32} />
              </div>
              <p className="eyebrow mt-7">Order received</p>
              <h1 className="display mt-3 text-5xl">You’re almost there.</h1>
              <p className="mt-4 leading-7 text-[hsl(var(--muted-foreground))]">
                Your order <strong>{sentOrder.id}</strong> is saved. Complete
                the handoff in WhatsApp so we can confirm your kitchen time.
              </p>
              <p className="mt-4 text-sm leading-6 text-[hsl(var(--muted-foreground))]">
                {trackingReferenceSaved
                  ? "Your tracking details are saved on this device. Open tracking anytime to follow your order."
                  : "Keep your order ID and phone number handy; this device could not save your tracking details."}
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
                <a
                  href={`https://wa.me/2348124379140?text=${encodeURIComponent(`Hello De•Bite 👋 Following up on order ${sentOrder.id}.`)}`}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="link-reopen-whatsapp"
                  className="btn-primary"
                >
                  <MessageCircle size={17} /> Open WhatsApp
                </a>
                <Link
                  href="/track"
                  data-testid="link-track-new-order"
                  className="btn-ink"
                >
                  Track order
                </Link>
              </div>
            </div>
          </div>
        </main>
      </Shell>
    );
  return (
    <Shell>
      <main className="container-shell pb-20 pt-14">
        <div className="checkout-intro mb-10">
          <div>
            <p className="eyebrow mb-3">Almost home</p>
            <h1 className="display text-5xl sm:text-7xl">
              Your order,
              <br />
              <span className="text-[hsl(var(--accent))]">your way.</span>
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-[hsl(var(--muted-foreground))]">
              A few thoughtful details, then your favourites are on their way.
            </p>
          </div>
          <img
            src={foodImagePath("1536304993881-ff6e9eefa2a6")}
            alt="A freshly prepared De•Bite meal ready to enjoy"
            loading="lazy"
            decoding="async"
          />
        </div>
        {!cart.length ? (
          <EmptyMessage
            title="Your bag is waiting."
            copy="There is nothing here yet. Pick something delicious from the menu and come back."
            action={
              <Link
                href="/menu"
                data-testid="link-checkout-menu"
                className="btn-primary"
              >
                <Utensils size={16} /> Browse the menu
              </Link>
            }
          />
        ) : (
          <div className="grid gap-8 lg:grid-cols-[1fr_390px]">
            <div className="space-y-6">
              {" "}
              <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 sm:p-7">
                <div className="mb-5 flex items-center justify-between">
                  <h2 className="display text-2xl">What’s in the bag</h2>
                  <span className="mono text-xs text-[hsl(var(--muted-foreground))]">
                    {count} {count === 1 ? "item" : "items"}
                  </span>
                </div>
                {cart.map((line) => (
                  <div
                    key={`${line.item.id}-${JSON.stringify(line.customizations)}`}
                    className="flex gap-3 border-t border-[hsl(var(--border))] py-4"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[hsl(var(--muted))]">
                      {line.item.image ? (
                        <img
                          src={localFoodImage(line.item.image)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Soup
                          size={22}
                          className="text-[hsl(var(--secondary))]"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-3">
                        <div>
                          <h3 className="font-bold">{line.item.name}</h3>
                          {Object.keys(line.customizations).length > 0 && (
                            <p className="mt-1 text-xs text-[hsl(var(--muted-foreground))]">
                              {Object.entries(line.customizations)
                                .map(([key, val]) => `${key}: ${val}`)
                                .join(" · ")}
                            </p>
                          )}
                        </div>
                        <span className="mono text-sm">
                          {naira(line.unitPrice * line.quantity)}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`button-decrease-${line.item.id}`}
                          onClick={() =>
                            line.quantity === 1
                              ? removeFromCart(
                                  line.item.id,
                                  line.customizations,
                                )
                              : setQuantity(
                                  line.item.id,
                                  line.quantity - 1,
                                  line.customizations,
                                )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-[hsl(var(--border))]"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="mono w-5 text-center text-xs">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          data-testid={`button-increase-${line.item.id}`}
                          onClick={() =>
                            setQuantity(
                              line.item.id,
                              line.quantity + 1,
                              line.customizations,
                            )
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-full border border-[hsl(var(--border))]"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 sm:p-7">
                <h2 className="display mb-5 text-2xl">
                  How should we bring it?
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(["delivery", "pickup"] as const).map((type) => (
                    <button
                      type="button"
                      key={type}
                      data-testid={`button-order-type-${type}`}
                      onClick={() => setOrderType(type)}
                      className={`rounded-xl border p-4 text-left transition-colors ${orderType === type ? "border-[hsl(var(--secondary))] bg-[hsl(var(--secondary)/.1)]" : "border-[hsl(var(--border))]"}`}
                    >
                      <div className="mb-3 flex items-center gap-2 font-bold">
                        {type === "delivery" ? (
                          <Truck size={18} />
                        ) : (
                          <Store size={18} />
                        )}
                        {type === "delivery"
                          ? "Deliver to me"
                          : "I’ll pick it up"}
                      </div>
                      <p className="text-xs leading-5 text-[hsl(var(--muted-foreground))]">
                        {type === "delivery"
                          ? "We deliver across selected areas in Lagos."
                          : "Pick up at our Lekki Phase 1 kitchen."}
                      </p>
                    </button>
                  ))}
                </div>
                <div className="mt-6 grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-semibold">
                    Your name
                    <input
                      data-testid="input-customer-name"
                      value={form.name}
                      onChange={(e) => update("name", e.target.value)}
                      className="input-field mt-2"
                      placeholder="e.g. Tola Adeyemi"
                    />
                  </label>
                  <label className="text-sm font-semibold">
                    Phone number
                    <input
                      data-testid="input-customer-phone"
                      value={form.phone}
                      onChange={(e) => update("phone", e.target.value)}
                      className="input-field mt-2"
                      placeholder="0812 437 9140"
                      type="tel"
                    />
                  </label>
                </div>
                {orderType === "delivery" && (
                  <label className="mt-4 block text-sm font-semibold">
                    Delivery address
                    <textarea
                      data-testid="input-delivery-address"
                      value={form.address}
                      onChange={(e) => update("address", e.target.value)}
                      className="input-field mt-2 min-h-24 resize-y"
                      placeholder="House number, street, estate and landmark"
                    />
                  </label>
                )}
              </div>
            </div>
            <aside className="h-fit rounded-2xl bg-[hsl(var(--primary))] p-6 text-[hsl(var(--primary-foreground))] shadow-[var(--shadow-md)] lg:sticky lg:top-28">
              <h2 className="display text-3xl">Order summary</h2>
              <div className="mt-6 space-y-3 border-b border-[hsl(var(--primary-foreground)/.16)] pb-5 text-sm">
                <div className="flex justify-between">
                  <span className="text-[hsl(var(--primary-foreground)/.65)]">
                    Subtotal
                  </span>
                  <span>{naira(total)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[hsl(var(--primary-foreground)/.65)]">
                    Delivery
                  </span>
                  <span>{deliveryFee ? naira(deliveryFee) : "Free"}</span>
                </div>
                {total > 0 && total < 15000 && orderType === "delivery" && (
                  <p className="text-xs text-[hsl(var(--secondary))]">
                    Add {naira(15000 - total)} more for free delivery.
                  </p>
                )}
              </div>
              <div className="flex justify-between py-5 text-lg font-bold">
                <span>Total</span>
                <span className="mono text-[hsl(var(--secondary))]">
                  {naira(orderTotal)}
                </span>
              </div>
              <button
                type="button"
                data-testid="button-place-order"
                onClick={submit}
                disabled={
                  createOrder.isPending ||
                  !form.name ||
                  form.phone.length < 7 ||
                  (orderType === "delivery" && !form.address)
                }
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[hsl(var(--secondary))] py-3.5 font-bold text-[hsl(var(--secondary-foreground))] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {createOrder.isPending ? (
                  "Saving your order…"
                ) : (
                  <>
                    <MessageCircle size={17} /> Order via WhatsApp
                  </>
                )}
              </button>
              {createOrder.isError && (
                <p
                  data-testid="status-checkout-error"
                  className="mt-3 text-center text-xs text-red-200"
                >
                  We couldn’t save that order. Please try again.
                </p>
              )}
              <p className="mt-4 text-center text-xs leading-5 text-[hsl(var(--primary-foreground)/.54)]">
                You’ll confirm the order and payment with our team in WhatsApp.
              </p>
            </aside>
          </div>
        )}
      </main>
    </Shell>
  );
}

function TrackPage({
  initialOrder,
  initialReference,
  skipAutoLookup = false,
}: {
  initialOrder: Order | null;
  initialReference: ActiveOrderReference | null;
  skipAutoLookup?: boolean;
}) {
  const track = useTrackOrder();
  const cancelOrder = useCancelOrder();
  const { toast } = useToast();
  const [form, setForm] = useState(
    () =>
      initialReference ??
      readActiveOrderReference() ?? { orderId: "", phone: "" },
  );
  const [order, setOrder] = useState<Order | null>(initialOrder);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const hasAutoTracked = useRef(false);
  const setTrackedOrder = (tracked: Order) => {
    setOrder(tracked);
    setForm({ orderId: tracked.id, phone: tracked.phone });
    if (isTerminalOrderStatus(tracked.status)) {
      clearActiveOrderReference(tracked.id);
    } else if (
      !saveActiveOrderReference({ orderId: tracked.id, phone: tracked.phone })
    ) {
      toast({
        title: "Order found",
        description:
          "This device could not save your tracking details. Keep your order ID and phone number handy.",
      });
    }
  };
  const submit = () =>
    track.mutate(
      { data: { orderId: form.orderId, phone: form.phone } },
      { onSuccess: setTrackedOrder },
    );

  useEffect(() => {
    if (initialOrder) {
      setOrder(initialOrder);
      setForm({ orderId: initialOrder.id, phone: initialOrder.phone });
      return;
    }
    if (skipAutoLookup || hasAutoTracked.current) return;
    const saved = initialReference ?? readActiveOrderReference();
    if (!saved) return;
    hasAutoTracked.current = true;
    setForm(saved);
    track.mutate(
      { data: saved },
      {
        onSuccess: (tracked) => {
          setOrder(tracked);
          setForm({ orderId: tracked.id, phone: tracked.phone });
          if (isTerminalOrderStatus(tracked.status)) {
            clearActiveOrderReference(tracked.id);
          } else if (
            !saveActiveOrderReference({
              orderId: tracked.id,
              phone: tracked.phone,
            })
          ) {
            toast({
              title: "Order found",
              description:
                "This device could not save your tracking details. Keep your order ID and phone number handy.",
            });
          }
        },
      },
    );
  }, [initialOrder, initialReference, skipAutoLookup]);

  const cancelError = cancelOrder.error as (Error & { status?: number }) | null;
  const confirmCancel = () => {
    if (!order) return;
    cancelOrder.mutate(
      { data: { orderId: order.id, phone: order.phone } },
      {
        onSuccess: (updated) => {
          setOrder(updated);
          clearActiveOrderReference(updated.id);
          setCancelDialogOpen(false);
          toast({
            title: "Order cancelled",
            description: `Order ${updated.id} has been cancelled. The kitchen will not prepare it.`,
          });
        },
        onError: () => setCancelDialogOpen(false),
      },
    );
  };
  return (
    <Shell>
      <main className="container-shell pb-20 pt-14">
        <div className="mx-auto max-w-3xl">
          <div className="track-page-intro">
            <div>
              <p className="eyebrow mb-3">Where’s my food?</p>
              <h1 className="display text-5xl sm:text-7xl">
                Follow it
                <br />
                <span className="text-[hsl(var(--accent))]">
                  all the way home.
                </span>
              </h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-[hsl(var(--muted-foreground))]">
                Your order, updates and next steps — all together in one place.
              </p>
            </div>
            <FoodImage
              src={foodImagePath("1600891964599-f61ba0e24092")}
              alt="A freshly prepared meal packed and ready for delivery"
              loading="lazy"
              decoding="async"
            />
          </div>
          <section className="order-lookup-panel mt-10 rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-5 shadow-[var(--shadow-sm)] sm:p-7">
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">Order lookup</h2>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">
                  Enter your order ID and phone number to see the latest update.
                </p>
              </div>
              <span className="order-lookup-icon" aria-hidden="true">
                <Search size={19} />
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <label className="text-sm font-semibold">
                Order ID
                <input
                  type="text"
                  autoComplete="off"
                  data-testid="input-track-order-id"
                  value={form.orderId}
                  onChange={(event) =>
                    setForm({ ...form, orderId: event.target.value })
                  }
                  className="input-field mt-2"
                  placeholder="e.g. DB-1048"
                />
              </label>
              <label className="text-sm font-semibold">
                Phone number
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  data-testid="input-track-phone"
                  value={form.phone}
                  onChange={(event) =>
                    setForm({ ...form, phone: event.target.value })
                  }
                  className="input-field mt-2"
                  placeholder="0812 437 9140"
                />
              </label>
              <button
                type="button"
                data-testid="button-track-order"
                onClick={submit}
                disabled={
                  track.isPending ||
                  form.orderId.length < 4 ||
                  form.phone.length < 7
                }
                className="btn-primary h-[52px] disabled:opacity-40"
              >
                {track.isPending ? (
                  "Looking…"
                ) : (
                  <>
                    <Search size={16} /> Find order
                  </>
                )}
              </button>
            </div>
            {(track.isError || skipAutoLookup) && (
              <p
                data-testid="status-track-error"
                className="mt-4 flex items-center gap-2 text-sm text-[hsl(var(--destructive))]"
              >
                <X size={15} />{" "}
                {skipAutoLookup
                  ? "We couldn’t check your saved order just now. Check your connection, then try again."
                  : "We couldn’t find an order with those details."}
              </p>
            )}
          </section>
          {order && cancelOrder.isError && (
            <p
              data-testid="status-cancel-error"
              className="mt-6 flex items-start gap-2 rounded-xl border border-[hsl(var(--destructive)/.35)] bg-[hsl(var(--destructive)/.08)] px-4 py-3 text-sm leading-6 text-[hsl(var(--destructive))]"
              role="alert"
            >
              <X size={15} className="mt-1 shrink-0" />
              {cancelError?.status === 409
                ? "The kitchen has already started on this order, so it can no longer be cancelled. Message us on WhatsApp if something changed."
                : "We couldn’t cancel that order. Check your connection and try again."}
            </p>
          )}
          {order && (
            <OrderTimeline
              order={order}
              onCancel={() => setCancelDialogOpen(true)}
              cancelling={cancelOrder.isPending}
            />
          )}
          {order && (
            <AlertDialog
              open={cancelDialogOpen}
              onOpenChange={setCancelDialogOpen}
            >
              <AlertDialogContent className="max-w-md rounded-[1.75rem] border-[hsl(var(--border))] bg-[hsl(var(--card))] p-7 text-left shadow-[var(--shadow-md)] sm:p-8">
                <AlertDialogHeader>
                  <AlertDialogTitle>Cancel order {order.id}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This stops the kitchen from preparing your{" "}
                    {order.orderType === "delivery" ? "delivery" : "pickup"}{" "}
                    order of {naira(order.total)}. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel
                    data-testid="button-keep-order"
                    disabled={cancelOrder.isPending}
                  >
                    Keep my order
                  </AlertDialogCancel>
                  <AlertDialogAction
                    data-testid="button-confirm-cancel-order"
                    disabled={cancelOrder.isPending}
                    onClick={(event) => {
                      event.preventDefault();
                      confirmCancel();
                    }}
                    className="bg-[hsl(var(--destructive))] text-white hover:bg-[hsl(var(--destructive)/.9)]"
                  >
                    {cancelOrder.isPending
                      ? "Cancelling…"
                      : "Yes, cancel order"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </main>
    </Shell>
  );
}
function OrderTimeline({
  order,
  onCancel,
  cancelling = false,
}: {
  order: Order;
  onCancel?: () => void;
  cancelling?: boolean;
}) {
  const current = statuses.indexOf(order.status);
  const isCancelled = order.status === "cancelled";
  const canCancel =
    !isCancelled &&
    cancellableStatuses.includes(order.status) &&
    Boolean(onCancel);
  return (
    <div
      className={`mt-10 rounded-2xl border p-6 sm:p-9 ${isCancelled ? "border-[hsl(var(--destructive)/.4)] bg-[hsl(var(--destructive)/.08)] text-[hsl(var(--foreground))]" : "border-transparent bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[hsl(var(--primary-foreground)/.14)] pb-6">
        <div>
          <p className="eyebrow !text-[hsl(var(--secondary))]">
            Order {order.id}
          </p>
          <h2
            data-testid="text-tracked-status"
            className="display mt-2 text-3xl"
          >
            {statusLabels[order.status]}
          </h2>
          <p
            className={`mt-1 text-sm ${isCancelled ? "text-[hsl(var(--muted-foreground))]" : "text-[hsl(var(--primary-foreground)/.62)]"}`}
          >
            For {order.customerName} ·{" "}
            {order.orderType === "delivery" ? "Delivery" : "Pickup"}
          </p>
        </div>
        <span className="mono rounded-full bg-[hsl(var(--primary-foreground)/.1)] px-3 py-2 text-sm text-[hsl(var(--secondary))]">
          {naira(order.total)}
        </span>
      </div>
      {isCancelled && (
        <div
          data-testid="panel-order-cancelled"
          className="mt-6 rounded-xl border border-[hsl(var(--destructive)/.3)] bg-[hsl(var(--background)/.7)] p-5 text-sm leading-6 text-[hsl(var(--foreground)/.85)]"
        >
          <p className="font-bold text-[hsl(var(--destructive))]">
            This order has been cancelled.
          </p>
          <p className="mt-1">
            The kitchen will not prepare it and no payment is due. If this was a
            mistake, place a fresh order whenever you’re ready.
          </p>
        </div>
      )}
      {!isCancelled && (
        <div className="mt-8 space-y-5">
          {statuses.map((status, index) => (
            <div key={status} className="flex gap-4">
              <div
                className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${index <= current ? "bg-[hsl(var(--secondary))] text-[hsl(var(--primary))]" : "border border-[hsl(var(--primary-foreground)/.25)] text-[hsl(var(--primary-foreground)/.35)]"}`}
              >
                {index <= current ? (
                  <BadgeCheck size={16} />
                ) : (
                  <span className="text-xs">{index + 1}</span>
                )}
                {index < statuses.length - 1 && (
                  <span
                    className={`absolute left-1/2 top-8 h-5 w-px ${index < current ? "bg-[hsl(var(--secondary))]" : "bg-[hsl(var(--primary-foreground)/.18)]"}`}
                  />
                )}
              </div>
              <div className={index <= current ? "" : "opacity-40"}>
                <p className="font-semibold">{statusLabels[status]}</p>
                <p className="mt-0.5 text-xs text-[hsl(var(--primary-foreground)/.55)]">
                  {index === current
                    ? "This is where your order is right now."
                    : index < current
                      ? "Done"
                      : "Up next"}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      {canCancel && (
        <div className="mt-8 flex flex-col gap-3 border-t border-[hsl(var(--primary-foreground)/.14)] pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-5 text-[hsl(var(--primary-foreground)/.6)]">
            Changed your mind? You can cancel as long as the kitchen hasn’t
            started preparing.
          </p>
          <button
            type="button"
            data-testid="button-cancel-order"
            onClick={onCancel}
            disabled={cancelling}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-[hsl(var(--destructive)/.6)] px-5 py-2.5 text-sm font-bold text-[hsl(var(--destructive))] transition-colors hover:bg-[hsl(var(--destructive))] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X size={15} /> {cancelling ? "Cancelling…" : "Cancel order"}
          </button>
        </div>
      )}
    </div>
  );
}

function AboutPage() {
  return (
    <Shell>
      <main>
        <PageIntro
          eyebrow="Our story"
          title={
            <>
              Made with Care.
              <br />
              <span className="text-[hsl(var(--accent))]">
                Served with Pride.
              </span>
            </>
          }
          copy="De•Bite is for people who believe good food should feel effortless — fresh, considered, and inspired by flavours worth sharing."
        />
        <section
          data-reveal
          className="container-shell grid gap-12 py-16 md:grid-cols-[.8fr_1.2fr] md:py-24"
        >
          <div className="about-photo relative min-h-[360px] overflow-hidden rounded-[2rem] bg-[hsl(var(--primary))]">
            <FoodImage
              src={foodImagePath("1603133872878-684f208fb84b")}
              alt="A platter of fried rice with vegetables and herbs"
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover opacity-70"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[hsl(var(--primary)/.85)] via-transparent to-[hsl(var(--primary)/.2)]" />
            <img
              src={logoPath}
              alt=""
              className="absolute bottom-5 right-5 h-24 w-24 rounded-full border border-[hsl(var(--primary-foreground)/.25)] bg-[hsl(var(--background)/.88)] p-3 object-contain shadow-xl"
            />
            <span className="absolute left-7 top-7 max-w-[150px] font-mono text-xs uppercase leading-5 tracking-widest text-[hsl(var(--secondary))]">
              Good food, with a little more intention.
            </span>
          </div>
          <div className="self-center">
            <p className="eyebrow mb-4">Why we cook</p>
            <h2 className="display text-4xl sm:text-5xl">
              Good food, done properly.
            </h2>
            <div className="mt-6 space-y-5 text-base leading-8 text-[hsl(var(--muted-foreground))]">
              <p>
                Our menu brings comforting classics and flavour inspiration from
                kitchens around the world together. Every dish is carefully
                prepared, with no shortcuts and no compromises.
              </p>
              <p>
                Whether it’s a quiet night in, a quick lunch or a table full of
                friends, we make ordering something delicious simple, reliable
                and worth looking forward to.
              </p>
            </div>
            <Link
              href="/menu"
              data-testid="link-about-menu"
              className="btn-ink mt-8"
            >
              Taste the story <ArrowRight size={16} />
            </Link>
          </div>
        </section>
        <section data-reveal className="bg-[hsl(var(--muted)/.55)]">
          <div className="container-shell py-20">
            <SectionTitle
              eyebrow="What guides us"
              title="Warmth is a standard."
            />
            <div className="grid gap-6 md:grid-cols-3">
              <Value
                icon={<Soup />}
                title="Keep it real"
                copy="Honest flavours, proper ingredients and portions that respect your appetite."
              />
              <Value
                icon={<Sparkles />}
                title="Make it lovely"
                copy="A little extra care in the details turns a takeaway into a moment worth looking forward to."
              />
              <Value
                icon={<HeartHandshake />}
                title="Know your people"
                copy="We bring familiar comforts and fresh discoveries together, with generous portions made for sharing."
              />
            </div>
          </div>
        </section>
      </main>
    </Shell>
  );
}

function ContactPage() {
  const [sent, setSent] = useState(false);
  return (
    <Shell>
      <main>
        <PageIntro
          eyebrow="Say hello"
          title={
            <>
              We’re here
              <br />
              <span className="text-[hsl(var(--accent))]">for the hungry.</span>
            </>
          }
          copy="Questions, catering ideas, a delivery note or a very specific craving? We’d love to hear from you."
        />
        <section
          data-reveal
          className="container-shell contact-layout grid gap-8 py-14 md:grid-cols-[.85fr_1.15fr] md:py-20"
        >
          <div className="space-y-7">
            <div className="contact-visual">
              <img
                src={peopleImagePath("contact-shared-table.jpg")}
                alt="Friends sharing a meal around the table"
                loading="lazy"
                decoding="async"
              />
              <div className="contact-visual-overlay" />
              <div className="contact-visual-copy">
                <p className="eyebrow !text-[hsl(var(--secondary))]">
                  Good things start with a hello
                </p>
                <p className="display mt-2 text-3xl">
                  Your next great meal starts with a hello.
                </p>
              </div>
            </div>
            <div className="contact-details">
              <ContactLine
                icon={<Phone />}
                label="Call or WhatsApp"
                value="0812 437 9140"
                href="https://wa.me/2348124379140"
              />
              <ContactLine
                icon={<MapPin />}
                label="Service location"
                value="Lagos, Nigeria"
              />
              <ContactLine
                icon={<Clock3 />}
                label="Opening hours"
                value={
                  <>
                    Mon–Sat: 10:00 AM – 9:00 PM
                    <br />
                    Sun: 12:00 PM – 8:00 PM
                    <br />
                    <span className="text-xs font-normal text-[hsl(var(--muted-foreground))]">
                      Last order: 45 minutes before closing
                    </span>
                  </>
                }
              />
              <ContactLine
                icon={<MessageCircle />}
                label="Email"
                value="raheemcoding101@gmail.com"
                href="mailto:raheemcoding101@gmail.com"
              />
              <div className="contact-areas">
                <p className="eyebrow mb-2">Launch service areas</p>
                <p className="text-sm leading-6 text-[hsl(var(--muted-foreground))]">
                  Lekki Phase 1 & 2 · Ajah · Sangotedo · Chevron · Ikate ·
                  Agungi · Victoria Island · Ikoyi
                </p>
              </div>
            </div>
          </div>
          <div className="contact-form-card rounded-2xl border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-6 sm:p-8">
            <p className="eyebrow mb-3">Drop a note</p>
            <h2 className="display text-3xl">Tell us what’s on your mind.</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-[hsl(var(--muted-foreground))]">
              We’re happy to help with an order, a dietary question or a bigger
              gathering.
            </p>
            {sent ? (
              <div className="mt-8 rounded-xl bg-[hsl(var(--secondary)/.14)] p-5">
                <BadgeCheck className="mb-3 text-[hsl(var(--primary))]" />
                <p className="font-bold">Message received.</p>
                <p className="mt-1 text-sm text-[hsl(var(--muted-foreground))]">
                  We’ll get back to you during kitchen hours.
                </p>
              </div>
            ) : (
              <form
                className="mt-7 space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  setSent(true);
                }}
              >
                <label className="block text-sm font-semibold">
                  Your name
                  <input
                    required
                    data-testid="input-contact-name"
                    className="input-field mt-2"
                    placeholder="What should we call you?"
                  />
                </label>
                <label className="block text-sm font-semibold">
                  Phone
                  <input
                    required
                    data-testid="input-contact-reply"
                    className="input-field mt-2"
                    placeholder="0812 437 9140"
                  />
                </label>
                <label className="block text-sm font-semibold">
                  Message
                  <textarea
                    required
                    data-testid="input-contact-message"
                    className="input-field mt-2 min-h-32 resize-y"
                    placeholder="Tell us everything."
                  />
                </label>
                <button
                  type="submit"
                  data-testid="button-submit-contact"
                  className="btn-primary w-full"
                >
                  Send message <ArrowRight size={16} />
                </button>
              </form>
            )}
          </div>
        </section>
      </main>
    </Shell>
  );
}
function ContactLine({
  icon,
  label,
  value,
  href,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  href?: string;
}) {
  return (
    <div className="flex gap-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--secondary)/.22)] text-[hsl(var(--primary))]">
        {icon}
      </div>
      <div>
        <p className="eyebrow !text-[hsl(var(--muted-foreground))]">{label}</p>
        {href ? (
          <a
            href={href}
            data-testid={`link-contact-${label}`}
            className="mt-1 block font-semibold hover:text-[hsl(var(--accent))]"
          >
            {value}
          </a>
        ) : (
          <p className="mt-1 font-semibold leading-6">{value}</p>
        )}
      </div>
    </div>
  );
}

const faqs = [
  [
    "How do I place an order?",
    "Browse the menu, customize your dishes, add them to your order, then complete the customer details at checkout. We save the order and open WhatsApp with a pre-filled message for our team.",
  ],
  [
    "What payment methods do you accept?",
    "We confirm orders and share payment instructions in WhatsApp. No payment is collected directly on this website.",
  ],
  [
    "How long does delivery take?",
    "Most orders arrive within 45–75 minutes, depending on your area and the kitchen queue. We will keep you updated if anything changes.",
  ],
  [
    "Which areas do you deliver to?",
    "Launch delivery areas are Lekki Phase 1 & 2, Ajah, Sangotedo, Chevron, Ikate, Agungi, Victoria Island and Ikoyi.",
  ],
  [
    "Can I customize my order?",
    "Yes. Where a dish has options, you can choose them before adding to your order.",
  ],
  [
    "How do I track my order?",
    "After payment is confirmed, our team will send your tracking details. Use the order ID and phone number on the Track order page.",
  ],
  [
    "What are your opening hours?",
    "Monday–Saturday: 10:00 AM–9:00 PM. Sunday: 12:00 PM–8:00 PM. Last order is 45 minutes before closing.",
  ],
  [
    "Can I cancel or change my order?",
    "Yes — while your order is still waiting for the kitchen (status: Order received or Payment confirmed), you can cancel it yourself on the Track order page using your order ID and phone number. Once preparation has started, cancellation is no longer possible; message us on WhatsApp as soon as possible and we’ll see what we can do.",
  ],
];
function FAQPage() {
  const [open, setOpen] = useState(0);
  return (
    <Shell>
      <main className="container-shell pb-20 pt-14">
        <section className="faq-intro">
          <div>
            <p className="eyebrow mb-3">Good to know</p>
            <h1 className="display text-5xl sm:text-7xl">
              Questions,
              <br />
              <span className="text-[hsl(var(--accent))]">answered.</span>
            </h1>
            <p className="mt-4 max-w-md text-sm leading-6 text-[hsl(var(--muted-foreground))]">
              Quick, clear answers for getting the good stuff to your table.
            </p>
          </div>
          <FoodImage
            src={foodImagePath("1490645935967-10de6ba17061")}
            alt="A fresh meal with colourful ingredients"
            loading="lazy"
            decoding="async"
          />
        </section>
        <div data-reveal className="faq-list mx-auto mt-14 max-w-3xl">
          {faqs.map(([question, answer], index) => (
            <div
              key={question}
              className="border-t border-[hsl(var(--border))]"
            >
              <button
                type="button"
                data-testid={`button-faq-${index}`}
                onClick={() => setOpen(open === index ? -1 : index)}
                className="flex w-full items-center justify-between gap-4 py-6 text-left font-bold"
              >
                <span>{question}</span>
                <ChevronDown
                  size={19}
                  className={`shrink-0 transition-transform ${open === index ? "rotate-180 text-[hsl(var(--accent))]" : ""}`}
                />
              </button>
              {open === index && (
                <p
                  data-testid={`text-faq-answer-${index}`}
                  className="max-w-2xl pb-6 pr-8 text-sm leading-7 text-[hsl(var(--muted-foreground))]"
                >
                  {answer}
                </p>
              )}
            </div>
          ))}
        </div>
      </main>
    </Shell>
  );
}

function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const privacy = kind === "privacy";
  return (
    <Shell>
      <main className="container-shell pb-20 pt-14">
        <section className="legal-intro">
          <div>
            <p className="eyebrow mb-3">The fine print</p>
            <h1 className="display text-5xl sm:text-7xl">
              {privacy ? "Privacy," : "Terms,"}
              <br />
              <span className="text-[hsl(var(--accent))]">
                {privacy ? "without the fog." : "kept human."}
              </span>
            </h1>
            <p className="mt-5 text-sm text-[hsl(var(--muted-foreground))]">
              Last updated: 12 June 2024
            </p>
          </div>
          <FoodImage
            src={foodImagePath(
              privacy
                ? "1498837167922-ddd27525d352"
                : "1559847844-5315695dadae",
            )}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
          />
        </section>
        <article className="legal-copy prose prose-stone max-w-3xl prose-headings:font-serif prose-headings:tracking-tight prose-p:leading-7 prose-a:text-[hsl(var(--accent))]">
          {privacy ? (
            <>
              <h2>What we collect</h2>
              <p>
                When you order from De•Bite, we collect the details needed to
                prepare and deliver your food: your name, phone number, delivery
                address and order information. We do not collect more than we
                need to serve you.
              </p>
              <h2>How we use it</h2>
              <p>
                We use your details to process orders, coordinate delivery,
                answer support questions and improve our kitchen operations. We
                may contact you about an active order through phone or WhatsApp.
              </p>
              <h2>Keeping it safe</h2>
              <p>
                We take reasonable steps to protect the information you share
                with us. Payment details are handled through the payment method
                or instructions provided during your order; De•Bite does not
                store card details.
              </p>
              <h2>Your choices</h2>
              <p>
                You can ask what personal information we hold about you or
                request that we correct or delete it, subject to records we need
                to keep for legal and operational reasons. Contact us at 0812
                437 9140.
              </p>
            </>
          ) : (
            <>
              <h2>Orders and payment</h2>
              <p>
                An order is confirmed when our team has acknowledged it on
                WhatsApp. Prices, availability and delivery times can change; we
                will tell you before proceeding when something affects your
                order.
              </p>
              <h2>Delivery and pickup</h2>
              <p>
                Delivery is ₦1,000, free for orders over ₦15,000. Delivery
                estimates are not guarantees and can be affected by traffic,
                weather and kitchen volume. Pickup orders should be collected
                from our Lekki Phase 1 kitchen during opening hours.
              </p>
              <h2>Cancellations</h2>
              <p>
                While your order is still awaiting confirmation or preparation
                has not started, you can cancel it yourself on the Track order
                page using your order ID and phone number. Once food preparation
                has started, self-service cancellation is no longer available;
                contact us as soon as possible on WhatsApp — a change,
                cancellation or refund may not be possible.
              </p>
              <h2>Food and allergies</h2>
              <p>
                Please tell our team about allergies or dietary needs before we
                confirm your order. Our kitchen handles common allergens and
                cannot guarantee an allergen-free environment.
              </p>
            </>
          )}
        </article>
      </main>
    </Shell>
  );
}

function LegacyAdminPage() {
  const client = useQueryClient();
  const orders = useListOrders({
    query: { queryKey: getListOrdersQueryKey() },
  });
  const menu = useListMenu({
    query: {
      queryKey: getListMenuQueryKey(),
      staleTime: MENU_QUERY_STALE_TIME_MS,
    },
  });
  const payment = useUpdateOrderPayment();
  const status = useUpdateOrderStatus();
  const availability = useUpdateMenuAvailability();
  const [tab, setTab] = useState<"orders" | "menu">("orders");
  const updateStatus = (id: string, next: KitchenOrderStatus) =>
    status.mutate(
      { id, data: { status: next } },
      {
        onSuccess: () =>
          client.invalidateQueries({ queryKey: getListOrdersQueryKey() }),
      },
    );
  const markPaid = (id: string) =>
    payment.mutate(
      { id, data: { paymentConfirmed: true } },
      {
        onSuccess: () =>
          client.invalidateQueries({ queryKey: getListOrdersQueryKey() }),
      },
    );
  const toggle = (item: MenuItem) =>
    availability.mutate(
      { id: item.id, data: { available: !item.available } },
      {
        onSuccess: () =>
          client.invalidateQueries({ queryKey: getListMenuQueryKey() }),
      },
    );
  const activeOrders = (orders.data ?? []).filter(
    (order) => order.status !== "completed" && order.status !== "cancelled",
  ).length;
  return (
    <div className="min-h-[100dvh] bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
      <div className="container-shell">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[hsl(var(--primary-foreground)/.13)] py-5">
          <Link
            href="/"
            data-testid="link-admin-home"
            className="flex items-center gap-3"
          >
            <img src={logoPath} alt="De•Bite" className="h-11 w-11" />
            <div>
              <p className="font-bold">De•Bite kitchen</p>
              <p className="mono text-[10px] uppercase tracking-wider text-[hsl(var(--primary-foreground)/.5)]">
                Operations desk
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-3 text-xs text-[hsl(var(--primary-foreground)/.6)]">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[hsl(var(--secondary))]" />{" "}
              Live view
            </span>
            <Link
              href="/menu"
              data-testid="link-admin-customer-menu"
              className="rounded-full border border-[hsl(var(--primary-foreground)/.2)] px-3 py-2 hover:border-[hsl(var(--secondary))]"
            >
              Customer menu
            </Link>
          </div>
        </header>
        <main className="py-10">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-5">
            <div>
              <p className="eyebrow !text-[hsl(var(--secondary))]">
                Today at a glance
              </p>
              <h1 className="display mt-2 text-5xl">
                Keep the kitchen moving.
              </h1>
            </div>
            <div className="flex gap-3">
              <div className="rounded-xl bg-[hsl(var(--primary-foreground)/.08)] px-4 py-3">
                <p className="mono text-2xl text-[hsl(var(--secondary))]">
                  {activeOrders}
                </p>
                <p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">
                  active orders
                </p>
              </div>
              <div className="rounded-xl bg-[hsl(var(--primary-foreground)/.08)] px-4 py-3">
                <p className="mono text-2xl text-[hsl(var(--secondary))]">
                  {(menu.data ?? []).filter((i) => i.available).length}
                </p>
                <p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">
                  items available
                </p>
              </div>
            </div>
          </div>
          <div className="mb-6 flex gap-2 border-b border-[hsl(var(--primary-foreground)/.13)]">
            <button
              type="button"
              data-testid="button-admin-orders-tab"
              onClick={() => setTab("orders")}
              className={`border-b-2 px-4 py-3 text-sm font-bold ${tab === "orders" ? "border-[hsl(var(--secondary))] text-[hsl(var(--secondary))]" : "border-transparent text-[hsl(var(--primary-foreground)/.55)]"}`}
            >
              Incoming orders
            </button>
            <button
              type="button"
              data-testid="button-admin-menu-tab"
              onClick={() => setTab("menu")}
              className={`border-b-2 px-4 py-3 text-sm font-bold ${tab === "menu" ? "border-[hsl(var(--secondary))] text-[hsl(var(--secondary))]" : "border-transparent text-[hsl(var(--primary-foreground)/.55)]"}`}
            >
              Menu availability
            </button>
          </div>
          {tab === "orders" ? (
            <AdminOrders
              orders={orders.data ?? []}
              loading={orders.isLoading}
              updateStatus={updateStatus}
              markPaid={markPaid}
            />
          ) : (
            <AdminMenu
              items={menu.data ?? []}
              loading={menu.isLoading}
              toggle={toggle}
            />
          )}
        </main>
      </div>
      <WhatsAppFloat />
    </div>
  );
}
function AdminOrders({
  orders,
  loading,
  updateStatus,
  markPaid,
}: {
  orders: Order[];
  loading: boolean;
  updateStatus: (id: string, status: KitchenOrderStatus) => void;
  markPaid: (id: string) => void;
}) {
  if (loading)
    return (
      <div className="space-y-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-28 rounded-2xl opacity-20" />
        ))}
      </div>
    );
  if (!orders.length)
    return (
      <div className="rounded-2xl border border-dashed border-[hsl(var(--primary-foreground)/.2)] p-12 text-center">
        <ShoppingBag className="mx-auto mb-3 text-[hsl(var(--secondary))]" />
        <p className="display text-2xl">No orders in the queue.</p>
        <p className="mt-2 text-sm text-[hsl(var(--primary-foreground)/.5)]">
          New orders will appear here as they land.
        </p>
      </div>
    );
  return (
    <div className="stagger-grid grid gap-4 lg:grid-cols-2">
      {orders.map((order) => (
        <div
          key={order.id}
          data-testid={`card-admin-order-${order.id}`}
          className={`rounded-2xl p-5 ${order.status === "cancelled" ? "border border-[hsl(var(--destructive)/.45)] bg-[hsl(var(--destructive)/.08)]" : "bg-[hsl(var(--primary-foreground)/.08)]"}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="mono text-xs text-[hsl(var(--secondary))]">
                {order.id}
              </p>
              <h2 className="mt-1 text-lg font-bold">{order.customerName}</h2>
              <p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">
                {order.orderType === "delivery"
                  ? order.address
                  : "Pickup at kitchen"}{" "}
                · {order.phone}
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${order.status === "cancelled" ? "bg-[hsl(var(--destructive)/.35)] text-[hsl(var(--destructive-foreground))]" : "bg-[hsl(var(--secondary)/.18)] text-[hsl(var(--secondary))]"}`}
            >
              {statusLabels[order.status]}
            </span>
          </div>
          <div className="my-4 border-y border-[hsl(var(--primary-foreground)/.12)] py-3 text-sm">
            {order.lines.map((line) => (
              <div key={line.itemId} className="flex justify-between py-1">
                <span>
                  {line.quantity} × {line.name}
                </span>
                <span className="mono text-xs">
                  {naira(line.unitPrice * line.quantity)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="mono font-bold">
              {naira(order.total)}{" "}
              <span className="font-sans text-xs text-[hsl(var(--primary-foreground)/.48)]">
                {order.paymentConfirmed ? "· paid" : "· payment pending"}
              </span>
            </span>
            <div className="flex gap-2">
              {order.status === "cancelled" ? (
                <span className="text-xs font-semibold text-[hsl(var(--primary-foreground)/.55)]">
                  Cancelled by customer
                </span>
              ) : (
                <>
                  {!order.paymentConfirmed && (
                    <button
                      type="button"
                      data-testid={`button-mark-paid-${order.id}`}
                      onClick={() => markPaid(order.id)}
                      className="rounded-full border border-[hsl(var(--secondary)/.5)] px-3 py-2 text-xs font-bold text-[hsl(var(--secondary))]"
                    >
                      Mark paid
                    </button>
                  )}
                  {order.status !== "completed" && (
                    <select
                      data-testid={`select-status-${order.id}`}
                      value={order.status}
                      onChange={(e) =>
                        updateStatus(
                          order.id,
                          e.target.value as KitchenOrderStatus,
                        )
                      }
                      className="rounded-full border border-[hsl(var(--primary-foreground)/.2)] bg-[hsl(var(--primary))] px-3 py-2 text-xs text-[hsl(var(--primary-foreground))]"
                    >
                      <option value={order.status}>
                        {statusLabels[order.status]}
                      </option>
                      {statuses
                        .filter((s) => s !== order.status)
                        .map((s) => (
                          <option key={s} value={s}>
                            {statusLabels[s]}
                          </option>
                        ))}
                    </select>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
function AdminMenu({
  items,
  loading,
  toggle,
}: {
  items: MenuItem[];
  loading: boolean;
  toggle: (item: MenuItem) => void;
}) {
  if (loading)
    return (
      <div className="space-y-3">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton h-16 rounded-xl opacity-20" />
        ))}
      </div>
    );
  return (
    <div className="overflow-hidden rounded-2xl bg-[hsl(var(--primary-foreground)/.08)]">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-4 border-b border-[hsl(var(--primary-foreground)/.1)] p-4 last:border-0"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[hsl(var(--primary-foreground)/.1)]">
              {item.image ? (
                <img
                  src={localFoodImage(item.image)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Soup size={18} className="text-[hsl(var(--secondary))]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold">{item.name}</p>
              <p className="text-xs text-[hsl(var(--primary-foreground)/.5)]">
                {item.category} · {naira(item.price)}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid={`button-toggle-availability-${item.id}`}
            onClick={() => toggle(item)}
            className={`rounded-full px-3 py-2 text-xs font-bold transition-colors ${item.available ? "bg-[hsl(var(--secondary)/.2)] text-[hsl(var(--secondary))]" : "bg-[hsl(var(--primary-foreground)/.12)] text-[hsl(var(--primary-foreground)/.5)]"}`}
          >
            {item.available ? "Available" : "Sold out"}
          </button>
        </div>
      ))}
    </div>
  );
}

const adminStatusLabels: Record<AdminOrderStatus, string> = {
  received: "Received",
  preparing: "Preparing",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
};
const adminStatuses: AdminOrderStatus[] = [
  "received",
  "preparing",
  "out_for_delivery",
  "delivered",
  "completed",
];

function AdminLoginScreen({
  password,
  setPassword,
  onSubmit,
  pending,
  failed,
}: {
  password: string;
  setPassword: (value: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  pending: boolean;
  failed: boolean;
}) {
  return (
    <main className="admin-login-page flex min-h-[100dvh] items-center justify-center bg-[hsl(var(--primary))] px-4 py-10 text-[hsl(var(--primary-foreground))]">
      <FoodImage
        src={foodImagePath("1565299624946-b28f40a0ae38")}
        alt=""
        aria-hidden="true"
        className="admin-login-image"
      />
      <div className="admin-login-shade" />
      <div className="admin-login-card w-full max-w-md rounded-[2rem] border border-[hsl(var(--primary-foreground)/.14)] bg-[hsl(var(--primary-foreground)/.08)] p-7 shadow-2xl sm:p-10">
        <Link
          href="/"
          data-testid="link-admin-login-home"
          className="flex items-center gap-3"
        >
          <img src={logoPath} alt="De•Bite" className="h-12 w-12" />
          <span className="font-bold">De•Bite kitchen</span>
        </Link>
        <p className="eyebrow mt-12 !text-[hsl(var(--secondary))]">
          Private operations
        </p>
        <h1 className="display mt-3 text-5xl">Welcome back.</h1>
        <p className="mt-4 text-sm leading-6 text-[hsl(var(--primary-foreground)/.62)]">
          Enter the kitchen password to view and manage live orders.
        </p>
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <label className="block text-sm font-semibold">
            Admin password
            <input
              autoFocus
              required
              autoComplete="current-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              data-testid="input-admin-password"
              className="input-field mt-2 !border-[hsl(var(--primary-foreground)/.2)] !bg-[hsl(var(--primary-foreground)/.08)] !text-[hsl(var(--primary-foreground))]"
            />
          </label>
          {failed && (
            <p
              data-testid="status-admin-login-error"
              className="text-sm text-[hsl(var(--secondary))]"
            >
              That password didn’t match. Try again.
            </p>
          )}
          <button
            type="submit"
            data-testid="button-admin-login"
            disabled={pending || !password}
            className="btn-primary w-full disabled:opacity-50"
          >
            {pending ? "Checking…" : "Unlock kitchen"}
          </button>
        </form>
      </div>
    </main>
  );
}

type AdminNotification = {
  id: number;
  type:
    | "new_order"
    | "payment_successful"
    | "payment_failed"
    | "order_cancelled"
    | "order_status_updated";
  orderId: string;
  title: string;
  description: string;
  customerName: string | null;
  orderTotal: number | null;
  orderStatus: string;
  createdAt: string;
  readAt: string | null;
};

type AdminNotificationPage = {
  notifications: AdminNotification[];
  unreadCount: number;
  hasMore: boolean;
  nextBeforeId: number | null;
};

type AdminNotificationEvent =
  { kind: "created"; notification: AdminNotification } | { kind: "changed" };

const SOUND_PREFERENCE_KEY = "debite.admin-notification-sound.v1";

async function fetchAdminNotifications(
  beforeId?: number,
): Promise<AdminNotificationPage> {
  const query = beforeId === undefined ? "" : `?beforeId=${beforeId}`;
  const response = await fetch(`/api/admin/notifications${query}`);
  if (!response.ok) throw new Error("Could not load admin notifications.");
  return response.json() as Promise<AdminNotificationPage>;
}

function readNotificationSoundPreference(): boolean {
  try {
    return window.localStorage.getItem(SOUND_PREFERENCE_KEY) === "true";
  } catch (error) {
    console.error("Could not read the notification sound preference.", error);
    return false;
  }
}

function notificationTimeLabel(createdAt: string): string {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function AdminNotificationBell({
  onSelectOrder,
  onConnectionChange,
}: {
  onSelectOrder: (orderId: string) => void;
  onConnectionChange: (connected: boolean) => void;
}) {
  const client = useQueryClient();
  const rootRef = useRef<HTMLDivElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const seenNotificationIds = useRef(new Set<number>());
  const notificationEventVersion = useRef(0);
  const markingReadIds = useRef(new Set<number>());
  const soundEnabledRef = useRef(false);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(
    readNotificationSoundPreference,
  );
  const [soundReady, setSoundReady] = useState(false);
  const [soundUnavailable, setSoundUnavailable] = useState(false);
  const [bellPulse, setBellPulse] = useState(false);

  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    let active = true;
    let hasConnected = false;
    let pulseTimer: number | undefined;

    const applyPage = (page: AdminNotificationPage, append: boolean) => {
      page.notifications.forEach((notification) =>
        seenNotificationIds.current.add(notification.id),
      );
      setNotifications((current) => {
        const merged = append
          ? [...current, ...page.notifications]
          : [...page.notifications, ...current];
        return Array.from(
          new Map(
            merged.map((notification) => [notification.id, notification]),
          ).values(),
        ).sort((left, right) => right.id - left.id);
      });
      setUnreadCount(page.unreadCount);
      setHasMore(page.hasMore);
      setNextBeforeId(page.nextBeforeId);
      setError("");
      setLoading(false);
    };

    const loadLatest = async () => {
      try {
        let page: AdminNotificationPage;
        let versionAtStart: number;

        do {
          versionAtStart = notificationEventVersion.current;
          page = await fetchAdminNotifications();
        } while (active && versionAtStart !== notificationEventVersion.current);

        if (active) applyPage(page, false);
      } catch (loadError) {
        if (active) {
          setLoading(false);
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load admin notifications.",
          );
        }
      }
    };

    void loadLatest();
    const stream = new EventSource("/api/admin/notifications/stream");
    stream.onopen = () => {
      if (!active) return;
      setConnected(true);
      onConnectionChange(true);
      if (hasConnected) void loadLatest();
      hasConnected = true;
    };
    stream.onerror = () => {
      if (!active) return;
      setConnected(false);
      onConnectionChange(false);
    };
    stream.addEventListener("notification", (rawEvent) => {
      if (!active) return;
      let event: AdminNotificationEvent;
      try {
        event = JSON.parse(
          (rawEvent as MessageEvent<string>).data,
        ) as AdminNotificationEvent;
      } catch (parseError) {
        console.error("Could not read a live admin notification.", parseError);
        return;
      }
      notificationEventVersion.current += 1;
      if (event.kind === "changed") {
        void loadLatest();
        void client.invalidateQueries({
          queryKey: getListAdminOrdersQueryKey(),
        });
        return;
      }
      notificationEventVersion.current += 1;
      const notification = event.notification;
      if (seenNotificationIds.current.has(notification.id)) return;
      seenNotificationIds.current.add(notification.id);
      setNotifications((current) =>
        [
          notification,
          ...current.filter((item) => item.id !== notification.id),
        ].sort((left, right) => right.id - left.id),
      );
      if (!notification.readAt) setUnreadCount((current) => current + 1);
      void client.invalidateQueries({ queryKey: getListAdminOrdersQueryKey() });

      if (notification.type === "new_order") {
        setBellPulse(true);
        if (pulseTimer !== undefined) window.clearTimeout(pulseTimer);
        pulseTimer = window.setTimeout(() => setBellPulse(false), 900);
        const audio = audioContextRef.current;
        if (soundEnabledRef.current && audio?.state === "running") {
          const firstTone = audio.createOscillator();
          const firstGain = audio.createGain();
          const now = audio.currentTime;
          firstTone.type = "sine";
          firstTone.frequency.setValueAtTime(740, now);
          firstGain.gain.setValueAtTime(0.0001, now);
          firstGain.gain.exponentialRampToValueAtTime(0.045, now + 0.02);
          firstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
          firstTone.connect(firstGain);
          firstGain.connect(audio.destination);
          firstTone.start(now);
          firstTone.stop(now + 0.17);

          const secondTone = audio.createOscillator();
          const secondGain = audio.createGain();
          secondTone.type = "sine";
          secondTone.frequency.setValueAtTime(988, now + 0.14);
          secondGain.gain.setValueAtTime(0.0001, now + 0.14);
          secondGain.gain.exponentialRampToValueAtTime(0.035, now + 0.16);
          secondGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
          secondTone.connect(secondGain);
          secondGain.connect(audio.destination);
          secondTone.start(now + 0.14);
          secondTone.stop(now + 0.31);
        }
      }
    });

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      active = false;
      stream.close();
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
      if (pulseTimer !== undefined) window.clearTimeout(pulseTimer);
      const audio = audioContextRef.current;
      audioContextRef.current = null;
      if (audio && audio.state !== "closed") void audio.close();
      onConnectionChange(false);
    };
  }, [client, onConnectionChange]);

  const loadOlder = async () => {
    if (nextBeforeId === null || loadingOlder) return;
    setLoadingOlder(true);
    try {
      applyOlderPage(await fetchAdminNotifications(nextBeforeId));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load older notifications.",
      );
    } finally {
      setLoadingOlder(false);
    }
  };

  const applyOlderPage = (page: AdminNotificationPage) => {
    page.notifications.forEach((notification) =>
      seenNotificationIds.current.add(notification.id),
    );
    setNotifications((current) =>
      Array.from(
        new Map(
          [...current, ...page.notifications].map((notification) => [
            notification.id,
            notification,
          ]),
        ).values(),
      ).sort((left, right) => right.id - left.id),
    );
    setUnreadCount(page.unreadCount);
    setHasMore(page.hasMore);
    setNextBeforeId(page.nextBeforeId);
    setError("");
  };

  const markRead = async (id: number) => {
    if (markingReadIds.current.has(id)) return;
    markingReadIds.current.add(id);
    try {
      const response = await fetch(`/api/admin/notifications/${id}/read`, {
        method: "PATCH",
      });
      if (!response.ok)
        throw new Error("Could not mark this notification as read.");
      const updated = (await response.json()) as AdminNotification;
      setNotifications((current) =>
        current.map((item) => (item.id === id ? updated : item)),
      );
      if (notifications.some((item) => item.id === id && !item.readAt)) {
        setUnreadCount((current) => Math.max(0, current - 1));
      }
      setError("");
    } catch (markError) {
      setError(
        markError instanceof Error
          ? markError.message
          : "Could not mark this notification as read.",
      );
    } finally {
      markingReadIds.current.delete(id);
    }
  };

  const markAllRead = async () => {
    try {
      const response = await fetch("/api/admin/notifications/read-all", {
        method: "POST",
      });
      if (!response.ok)
        throw new Error("Could not mark notifications as read.");
      const readAt = new Date().toISOString();
      setNotifications((current) =>
        current.map((item) => (item.readAt ? item : { ...item, readAt })),
      );
      setUnreadCount(0);
      setError("");
    } catch (markError) {
      setError(
        markError instanceof Error
          ? markError.message
          : "Could not mark notifications as read.",
      );
    }
  };

  const toggleSound = async () => {
    if (soundEnabled && soundReady) {
      setSoundEnabled(false);
      soundEnabledRef.current = false;
      try {
        window.localStorage.setItem(SOUND_PREFERENCE_KEY, "false");
      } catch (storageError) {
        console.error(
          "Could not save the notification sound preference.",
          storageError,
        );
      }
      setSoundReady(false);
      const current = audioContextRef.current;
      audioContextRef.current = null;
      if (current && current.state !== "closed") await current.close();
      return;
    }

    setSoundEnabled(true);
    soundEnabledRef.current = true;
    try {
      window.localStorage.setItem(SOUND_PREFERENCE_KEY, "true");
    } catch (storageError) {
      console.error(
        "Could not save the notification sound preference.",
        storageError,
      );
    }

    try {
      let audio = audioContextRef.current;
      if (!audio || audio.state === "closed") {
        audio = new window.AudioContext();
        audioContextRef.current = audio;
      }
      await audio.resume();
      const ready = audio.state === "running";
      setSoundReady(ready);
      setSoundUnavailable(!ready);
    } catch (audioError) {
      console.warn(
        "Browser audio is unavailable for admin notifications.",
        audioError,
      );
      setSoundReady(false);
      setSoundUnavailable(true);
    }
  };

  const selectNotification = (notification: AdminNotification) => {
    if (!notification.readAt) void markRead(notification.id);
    setOpen(false);
    onSelectOrder(notification.orderId);
  };

  return (
    <div ref={rootRef} className="admin-notification-root">
      <button
        type="button"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        aria-controls="admin-notification-panel"
        onClick={() => setOpen((current) => !current)}
        className={`admin-notification-trigger ${bellPulse ? "admin-notification-trigger-new" : ""}`}
        data-testid="button-admin-notifications"
      >
        <Bell size={19} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="admin-notification-badge">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <section
          id="admin-notification-panel"
          className="admin-notification-panel"
          aria-label="Admin notifications"
        >
          <header className="admin-notification-panel-head">
            <div>
              <p className="eyebrow !text-[hsl(var(--secondary))]">
                Kitchen updates
              </p>
              <h2 className="display mt-1 text-2xl">Notifications</h2>
            </div>
            <button
              type="button"
              className="admin-notification-close"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </button>
          </header>
          <div className="admin-notification-controls">
            <span
              className={
                connected
                  ? "admin-notification-connection is-connected"
                  : "admin-notification-connection"
              }
            >
              <span />
              {connected
                ? "Live updates connected"
                : "Reconnecting to live updates"}
            </span>
            <button
              type="button"
              onClick={() => void toggleSound()}
              className="admin-notification-sound"
              aria-pressed={soundEnabled && soundReady}
            >
              {soundEnabled && soundReady ? (
                <Volume2 size={15} />
              ) : (
                <VolumeX size={15} />
              )}
              {soundEnabled && soundReady
                ? "Sound on"
                : soundEnabled
                  ? "Enable sound"
                  : "Sound off"}
            </button>
          </div>
          {soundUnavailable && soundEnabled && (
            <p className="admin-notification-hint" role="status">
              Your browser blocked audio. Select “Enable sound” to allow it.
            </p>
          )}
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="admin-notification-mark-all"
            >
              <CheckCheck size={15} /> Mark all as read
            </button>
          )}
          {error && (
            <p className="admin-notification-error" role="alert">
              {error}
            </p>
          )}
          {loading ? (
            <p className="admin-notification-empty">Loading notifications…</p>
          ) : notifications.length === 0 ? (
            <div className="admin-notification-empty">
              <Bell size={22} />
              <p>You’re all caught up.</p>
              <span>New orders will appear here.</span>
            </div>
          ) : (
            <div className="admin-notification-list">
              {notifications.map((notification) => (
                <article
                  key={notification.id}
                  className={`admin-notification-item ${notification.readAt ? "is-read" : "is-unread"}`}
                >
                  <button
                    type="button"
                    onClick={() => selectNotification(notification)}
                    className="admin-notification-open"
                    aria-label={`Open order ${notification.orderId}: ${notification.title}`}
                  >
                    <span className="admin-notification-status-icon">
                      {notification.type === "new_order" ? (
                        <ShoppingBag size={16} />
                      ) : notification.type === "payment_successful" ? (
                        <BadgeCheck size={16} />
                      ) : notification.type === "payment_failed" ||
                        notification.type === "order_cancelled" ? (
                        <X size={16} />
                      ) : (
                        <RefreshCw size={16} />
                      )}
                    </span>
                    <span className="admin-notification-copy">
                      <strong>{notification.title}</strong>
                      <span>{notification.description}</span>
                      <span className="admin-notification-order-id">
                        Order {notification.orderId}
                      </span>
                      <time dateTime={notification.createdAt}>
                        {notificationTimeLabel(notification.createdAt)}
                      </time>
                    </span>
                    {!notification.readAt && (
                      <span
                        className="admin-notification-unread-dot"
                        aria-label="Unread"
                      />
                    )}
                  </button>
                  {!notification.readAt && (
                    <button
                      type="button"
                      className="admin-notification-mark-read"
                      aria-label={`Mark order ${notification.orderId} as read`}
                      onClick={() => void markRead(notification.id)}
                    >
                      <Check size={15} />
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
          {hasMore && (
            <button
              type="button"
              className="admin-notification-older"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
            >
              {loadingOlder ? "Loading…" : "View older notifications"}
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function AdminPage() {
  const client = useQueryClient();
  const session = useGetAdminSession({
    query: { queryKey: getGetAdminSessionQueryKey(), retry: false },
  });
  const login = useAdminLogin();
  const authenticated = session.isSuccess && session.data.authenticated;
  const orders = useListAdminOrders({
    query: {
      enabled: authenticated,
      queryKey: getListAdminOrdersQueryKey(),
      retry: false,
    },
  });
  const status = useUpdateAdminOrderStatus();
  const [password, setPassword] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | AdminOrderStatus>(
    "all",
  );
  const [activeAdminTab, setActiveAdminTab] = useState<
    "orders" | "menu" | "analytics"
  >("orders");
  const [notificationsConnected, setNotificationsConnected] = useState(false);
  const [notificationOrderId, setNotificationOrderId] = useState<string | null>(
    null,
  );

  const selectNotificationOrder = useCallback((orderId: string) => {
    setActiveAdminTab("orders");
    setSearch(orderId);
    setNotificationOrderId(orderId);
  }, []);
  const updateNotificationConnection = useCallback((connected: boolean) => {
    setNotificationsConnected(connected);
  }, []);

  const submitLogin = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate(
      { data: { password } },
      {
        onSuccess: () => {
          setPassword("");
          void session.refetch();
        },
      },
    );
  };
  const updateStatus = (
    orderId: string,
    nextStatus: KitchenAdminOrderStatus,
  ) => {
    status.mutate(
      { orderId, data: { status: nextStatus } },
      {
        onSuccess: () =>
          void client.invalidateQueries({
            queryKey: getListAdminOrdersQueryKey(),
          }),
      },
    );
  };
  const toggleExpanded = (orderId: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  const allOrders = orders.data ?? [];
  const normalizedSearch = search.trim().toLowerCase();
  const visibleOrders = allOrders.filter((order) => {
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "completed"
        ? order.status === "completed" || order.status === "delivered"
        : order.status === statusFilter);

    const matchesSearch =
      !normalizedSearch ||
      [order.orderId, order.customerName, order.phone].some((value) =>
        value.toLowerCase().includes(normalizedSearch),
      );

    return matchesStatus && matchesSearch;
  });
  const openCount = allOrders.filter(
    (order) =>
      order.status !== "delivered" &&
      order.status !== "completed" &&
      order.status !== "cancelled",
  ).length;
  const cookingCount = allOrders.filter(
    (order) => order.status === "preparing",
  ).length;
  const deliveryCount = allOrders.filter(
    (order) => order.status === "out_for_delivery",
  ).length;
  const deliveredCount = allOrders.filter(
    (order) => order.status === "delivered" || order.status === "completed",
  ).length;

  useEffect(() => {
    if (
      !notificationOrderId ||
      activeAdminTab !== "orders" ||
      !allOrders.some((order) => order.orderId === notificationOrderId)
    )
      return;
    document
      .getElementById(`admin-order-${notificationOrderId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
    setNotificationOrderId(null);
  }, [activeAdminTab, allOrders, notificationOrderId]);

  if (session.isLoading)
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
        <p className="text-sm text-[hsl(var(--primary-foreground)/.65)]">
          Checking kitchen access…
        </p>
      </main>
    );
  if (!authenticated)
    return (
      <AdminLoginScreen
        password={password}
        setPassword={setPassword}
        onSubmit={submitLogin}
        pending={login.isPending}
        failed={login.isError}
      />
    );

  return (
    <main className="admin-dashboard min-h-[100dvh] bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]">
      <div className="container-shell">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[hsl(var(--primary-foreground)/.13)] py-5">
          <Link
            href="/"
            data-testid="link-admin-home"
            className="flex items-center gap-3"
          >
            <img src={logoPath} alt="De•Bite" className="h-11 w-11" />
            <div>
              <p className="font-bold">De•Bite kitchen</p>
              <p className="mono text-[10px] uppercase tracking-wider text-[hsl(var(--primary-foreground)/.5)]">
                Operations desk
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-3">
            <span
              className={`admin-live-pill ${notificationsConnected ? "is-connected" : ""}`}
            >
              <span />{" "}
              {notificationsConnected
                ? "Live updates connected"
                : "Reconnecting…"}
            </span>
            <AdminNotificationBell
              onSelectOrder={selectNotificationOrder}
              onConnectionChange={updateNotificationConnection}
            />
            <Link
              href="/menu"
              data-testid="link-admin-customer-menu"
              className="rounded-full border border-[hsl(var(--primary-foreground)/.2)] px-3 py-2 text-xs font-semibold hover:border-[hsl(var(--secondary))]"
            >
              Customer menu
            </Link>
          </div>
        </header>
        <section className="admin-dashboard-content py-8 sm:py-10">
          <div className="admin-hero">
            <FoodImage
              src={foodImagePath("1559847844-5315695dadae")}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
            />
            <div className="admin-hero-shade" />
            <div className="admin-hero-copy">
              <div>
                <p className="eyebrow !text-[hsl(var(--secondary))]">
                  Kitchen operations
                </p>
                <h1 className="display mt-2 text-5xl sm:text-6xl">
                  Service, in sync.
                </h1>
                <p className="mt-4 max-w-xl text-sm leading-6 text-[hsl(var(--primary-foreground)/.75)]">
                  A calm, clear view of every order moving from our kitchen to a
                  customer’s table.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void orders.refetch()}
                disabled={orders.isFetching}
                className="admin-refresh-button"
              >
                <RefreshCw
                  size={15}
                  className={orders.isFetching ? "animate-spin" : ""}
                />{" "}
                Refresh queue
              </button>
            </div>
          </div>

          <div className="admin-metric-grid" aria-label="Order summary">
            <div className="admin-metric">
              <span className="admin-metric-icon">
                <ShoppingBag size={18} />
              </span>
              <div>
                <p>{openCount}</p>
                <span>Open orders</span>
              </div>
            </div>
            <div className="admin-metric">
              <span className="admin-metric-icon">
                <Flame size={18} />
              </span>
              <div>
                <p>{cookingCount}</p>
                <span>In the kitchen</span>
              </div>
            </div>
            <div className="admin-metric">
              <span className="admin-metric-icon">
                <Truck size={18} />
              </span>
              <div>
                <p>{deliveryCount}</p>
                <span>On the road</span>
              </div>
            </div>
            <div className="admin-metric">
              <span className="admin-metric-icon">
                <BadgeCheck size={18} />
              </span>
              <div>
                <p>{deliveredCount}</p>
                <span>Delivered</span>
              </div>
            </div>
          </div>
          <nav className="admin-section-tabs" aria-label="Admin sections">
            <button
              type="button"
              className={activeAdminTab === "orders" ? "active" : ""}
              onClick={() => setActiveAdminTab("orders")}
            >
              Orders
            </button>
            <button
              type="button"
              className={activeAdminTab === "menu" ? "active" : ""}
              onClick={() => setActiveAdminTab("menu")}
            >
              Menu management
            </button>
            <button
              type="button"
              className={activeAdminTab === "analytics" ? "active" : ""}
              onClick={() => setActiveAdminTab("analytics")}
            >
              Revenue analytics
            </button>
          </nav>

          {activeAdminTab === "orders" && (
            <section className="admin-orders-section">
              <div className="admin-orders-heading">
                <div>
                  <p className="eyebrow !text-[hsl(var(--secondary))]">
                    The live queue
                  </p>
                  <h2 className="display mt-2 text-3xl sm:text-4xl">
                    Incoming orders{" "}
                    <span className="admin-order-count">
                      {allOrders.length}
                    </span>
                  </h2>
                </div>
                <div className="admin-order-tools">
                  <label className="admin-search">
                    <Search size={16} aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search name, phone or ID"
                      aria-label="Search orders"
                    />
                  </label>
                  <label className="sr-only" htmlFor="admin-status-filter">
                    Filter orders by status
                  </label>
                  <select
                    id="admin-status-filter"
                    value={statusFilter}
                    onChange={(event) =>
                      setStatusFilter(
                        event.target.value as "all" | AdminOrderStatus,
                      )
                    }
                    className="admin-filter"
                  >
                    <option value="all">All statuses</option>
                    {Object.entries(adminStatusLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {status.isError && (
                <p className="admin-error-message" role="alert">
                  We couldn’t update that order. Check the connection and select
                  its status again.
                </p>
              )}
              {orders.isLoading ? (
                <div className="space-y-4">
                  {[1, 2, 3].map((item) => (
                    <div
                      key={item}
                      className="skeleton h-44 rounded-2xl opacity-20"
                    />
                  ))}
                </div>
              ) : orders.isError ? (
                <div className="admin-empty-state">
                  <p className="display text-2xl">
                    The queue is taking a moment.
                  </p>
                  <p className="mt-2 text-sm text-[hsl(var(--primary-foreground)/.6)]">
                    We couldn’t load the Supabase orders. Check the connection,
                    then try again.
                  </p>
                  <button
                    type="button"
                    onClick={() => void orders.refetch()}
                    className="btn-primary mt-5"
                  >
                    <RefreshCw size={15} /> Try again
                  </button>
                </div>
              ) : !allOrders.length ? (
                <div className="admin-empty-state">
                  <ShoppingBag className="mx-auto mb-3 text-[hsl(var(--secondary))]" />
                  <p className="display text-2xl">No orders in the queue.</p>
                  <p className="mt-2 text-sm text-[hsl(var(--primary-foreground)/.55)]">
                    New orders will appear here as soon as they land.
                  </p>
                </div>
              ) : !visibleOrders.length ? (
                <div className="admin-empty-state">
                  <Search className="mx-auto mb-3 text-[hsl(var(--secondary))]" />
                  <p className="display text-2xl">
                    No orders match that search.
                  </p>
                  <p className="mt-2 text-sm text-[hsl(var(--primary-foreground)/.55)]">
                    Try another name, phone number or status.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                    }}
                    className="btn-ink mt-5"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="admin-order-list">
                  {visibleOrders.map((order) => (
                    <AdminSupabaseOrder
                      key={order.orderId}
                      order={order}
                      expanded={expanded.has(order.orderId)}
                      updating={
                        status.isPending &&
                        status.variables?.orderId === order.orderId
                      }
                      onToggle={() => toggleExpanded(order.orderId)}
                      onStatusChange={(next) =>
                        updateStatus(order.orderId, next)
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          )}
          {activeAdminTab === "menu" && <AdminMenuManagement />}
          {activeAdminTab === "analytics" && <RevenueAnalytics />}
        </section>
      </div>
    </main>
  );
}

function AdminSupabaseOrder({
  order,
  expanded,
  updating,
  onToggle,
  onStatusChange,
}: {
  order: AdminOrder;
  expanded: boolean;
  updating: boolean;
  onToggle: () => void;
  onStatusChange: (status: KitchenAdminOrderStatus) => void;
}) {
  return (
    <article
      id={`admin-order-${order.orderId}`}
      data-testid={`card-supabase-order-${order.orderId}`}
      className="admin-order-card"
    >
      <div className="admin-order-card-head">
        <div>
          <p className="admin-order-id mono">ORDER {order.orderId}</p>
          <h3 className="display mt-2 text-2xl">{order.customerName}</h3>
        </div>
        <span className={`admin-status-pill admin-status-${order.status}`}>
          {adminStatusLabels[order.status]}
        </span>
      </div>
      <div className="admin-order-fields">
        <AdminOrderField label="Phone" value={order.phone} />
        <AdminOrderField
          label="Order type"
          value={order.orderType === "delivery" ? "Delivery" : "Pickup"}
        />
        <AdminOrderField label="Order total" value={naira(order.total)} mono />
      </div>
      <div className="admin-order-card-actions">
        {order.status === "cancelled" ? (
          <p
            data-testid={`text-supabase-order-cancelled-${order.orderId}`}
            className="admin-cancelled-note"
          >
            Cancelled by customer
          </p>
        ) : (
          <label className="admin-status-control">
            <span>Move order to</span>
            <select
              data-testid={`select-supabase-order-status-${order.orderId}`}
              value={order.status}
              disabled={updating}
              onChange={(event) =>
                onStatusChange(event.target.value as KitchenAdminOrderStatus)
              }
            >
              <option value="received">{adminStatusLabels.received}</option>
              {adminStatuses
                .filter(
                  (status) => status !== "received" && status !== "cancelled",
                )
                .map((status) => (
                  <option key={status} value={status}>
                    {adminStatusLabels[status]}
                  </option>
                ))}
            </select>
          </label>
        )}
        <button
          type="button"
          data-testid={`button-expand-supabase-order-${order.orderId}`}
          aria-expanded={expanded}
          onClick={onToggle}
          className="admin-items-toggle"
        >
          {expanded ? "Hide items" : `View items (${order.items.length})`}
          <ChevronDown size={15} className={expanded ? "rotate-180" : ""} />
        </button>
      </div>
      {expanded && (
        <div
          data-testid={`panel-supabase-order-items-${order.orderId}`}
          className="admin-order-items"
        >
          <p className="eyebrow !text-[hsl(var(--secondary))]">In this order</p>
          {order.items.length ? (
            <div className="mt-3 space-y-2">
              {order.items.map((item, index) => (
                <div
                  key={`${item.itemName}-${index}`}
                  className="admin-order-item"
                >
                  <span>
                    <strong>
                      {item.quantity} × {item.itemName}
                    </strong>
                    {Object.keys(item.customizations).length > 0 && (
                      <span className="ml-2 text-xs text-[hsl(var(--primary-foreground)/.55)]">
                        {Object.entries(item.customizations)
                          .map(([key, value]) => `${key}: ${String(value)}`)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-[hsl(var(--primary-foreground)/.55)]">
              No items recorded for this order.
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function AdminOrderField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <p className="eyebrow text-[10px] !text-[hsl(var(--primary-foreground)/.45)]">
        {label}
      </p>
      <p
        className={`mt-2 break-words text-sm font-semibold ${mono ? "mono" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

function AppRouter() {
  const [location, navigate] = useLocation();
  const trackOrder = useTrackOrder();
  const [resume, setResume] = useState(() => {
    const reference = readActiveOrderReference();
    return {
      reference,
      order: null as Order | null,
      checking: Boolean(reference),
      failed: false,
    };
  });
  const restoreStarted = useRef(false);

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [location]);

  useEffect(() => {
    if (restoreStarted.current) return;
    restoreStarted.current = true;
    const reference = resume.reference;
    if (!reference) return;
    if (location === "/admin") {
      setResume((current) => ({ ...current, checking: false }));
      return;
    }

    void trackOrder
      .mutateAsync({ data: reference })
      .then((order) => {
        if (isTerminalOrderStatus(order.status)) {
          clearActiveOrderReference(order.id);
          setResume({
            reference: null,
            order: location === "/track" ? order : null,
            checking: false,
            failed: false,
          });
          return;
        }

        setResume({ reference, order, checking: false, failed: false });
        if (location !== "/track") navigate("/track");
      })
      .catch((error: unknown) => {
        console.error(
          "Could not restore the saved order tracking session.",
          error,
        );
        const status =
          typeof error === "object" &&
          error !== null &&
          "status" in error &&
          typeof error.status === "number"
            ? error.status
            : undefined;
        if (status === 404) {
          clearActiveOrderReference(reference.orderId);
          setResume({
            reference: null,
            order: null,
            checking: false,
            failed: false,
          });
          return;
        }
        setResume({ reference, order: null, checking: false, failed: true });
        if (location !== "/track") navigate("/track");
      });
  }, [location]);

  useEffect(() => {
    const sections = document.querySelectorAll<HTMLElement>("[data-reveal]");
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !("IntersectionObserver" in window)
    ) {
      sections.forEach((section) => section.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    sections.forEach((section) => observer.observe(section));

    return () => observer.disconnect();
  }, [location]);

  if (resume.checking) {
    return (
      <Shell>
        <main className="container-shell flex min-h-[50vh] items-center justify-center py-20">
          <div className="text-center">
            <RefreshCw
              className="mx-auto animate-spin text-[hsl(var(--secondary))]"
              size={28}
            />
            <p className="display mt-5 text-2xl">Finding your latest order.</p>
            <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
              We’re checking its status before taking you back to tracking.
            </p>
          </div>
        </main>
      </Shell>
    );
  }

  return (
    <ErrorBoundary resetKey={location}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/menu" component={MenuPage} />
        <Route path="/checkout" component={CheckoutPage} />
        <Route path="/track">
          {() => (
            <TrackPage
              initialOrder={resume.order}
              initialReference={resume.reference}
              skipAutoLookup={resume.failed}
            />
          )}
        </Route>
        <Route path="/about" component={AboutPage} />
        <Route path="/contact" component={ContactPage} />
        <Route path="/faq" component={FAQPage} />
        <Route path="/privacy">
          <LegalPage kind="privacy" />
        </Route>
        <Route path="/terms">
          <LegalPage kind="terms" />
        </Route>
        <Route path="/admin" component={AdminPage} />
        <Route>
          <NotFound />
        </Route>
      </Switch>
    </ErrorBoundary>
  );
}
function NotFound() {
  return (
    <Shell>
      <main className="container-shell py-16">
        <section className="not-found-panel">
          <FoodImage
            src={foodImagePath("1626082927389-6cd097cdc6ec")}
            alt="A plate of fresh food from the De•Bite kitchen"
            loading="lazy"
            decoding="async"
          />
          <div className="not-found-shade" />
          <div className="not-found-copy">
            <p className="eyebrow !text-[hsl(var(--secondary))]">Wrong turn</p>
            <h1 className="display mt-3 text-5xl sm:text-6xl">
              That page is
              <br />
              <span className="text-[hsl(var(--secondary))]">
                not on the menu.
              </span>
            </h1>
            <Link
              href="/"
              data-testid="link-not-found-home"
              className="btn-primary mt-8"
            >
              Back home <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      </main>
    </Shell>
  );
}
function App() {
  const [cart, setCart] = useState<CartLine[]>([]);
  useEffect(() => {
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (favicon) favicon.href = logoPath;
  }, []);
  const value = useMemo<CartContextValue>(() => {
    const addToCart = (
      item: MenuItem,
      customizations: Record<string, string> = {},
      unitPrice = item.price,
    ) =>
      setCart((lines) => {
        const found = lines.find(
          (line) =>
            line.item.id === item.id &&
            sameCustomizations(line.customizations, customizations),
        );
        return found
          ? lines.map((line) =>
              line === found ? { ...line, quantity: line.quantity + 1 } : line,
            )
          : [...lines, { item, quantity: 1, customizations, unitPrice }];
      });
    const setQuantity = (
      itemId: string,
      quantity: number,
      customizations: Record<string, string> = {},
    ) =>
      setCart((lines) =>
        lines.map((line) =>
          line.item.id === itemId &&
          sameCustomizations(line.customizations, customizations)
            ? { ...line, quantity: Math.max(1, quantity) }
            : line,
        ),
      );
    const removeFromCart = (
      itemId: string,
      customizations: Record<string, string> = {},
    ) =>
      setCart((lines) =>
        lines.filter(
          (line) =>
            !(
              line.item.id === itemId &&
              sameCustomizations(line.customizations, customizations)
            ),
        ),
      );
    return {
      cart,
      addToCart,
      setQuantity,
      removeFromCart,
      clearCart: () => setCart([]),
      total: cart.reduce(
        (sum, line) => sum + line.unitPrice * line.quantity,
        0,
      ),
      count: cart.reduce((sum, line) => sum + line.quantity, 0),
    };
  }, [cart]);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <CartContext.Provider value={value}>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <AppRouter />
          </WouterRouter>
        </CartContext.Provider>
      </TooltipProvider>
      <Toaster />
    </QueryClientProvider>
  );
}
export default App;

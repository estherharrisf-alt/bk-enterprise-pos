"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Currency } from "@/lib/types";
import type { CatalogueProduct, CustomerView, VariationView } from "@/lib/data/views";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { ErrorNote, Loading, errorMessage, useToast } from "@/components/ui";
import { ProductBrowser } from "@/components/pos/product-browser";
import { CartPanel, type CartLine, type Tender } from "@/components/pos/cart-panel";
import { CustomerDialog } from "@/components/pos/customer-dialog";
import { OpenShiftPanel } from "@/components/pos/open-shift";

const newRequestId = () => crypto.randomUUID();

export default function SellPage() {
  const { repo, session, settings, user } = useAuthed();
  const router = useRouter();
  const toast = useToast();
  const shift = useQuery((r, s) => r.getOpenShift(s), []);
  const catalogue = useQuery((r, s) => r.listCatalogue(s), []);
  const categories = useQuery((r) => r.listCategories(), []);
  const customers = useQuery((r, s) => r.listCustomers(s), []);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [currency, setCurrency] = useState<Currency>("USD");
  const [discount, setDiscount] = useState(0);
  const [tenders, setTenders] = useState<Tender[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [pickCustomer, setPickCustomer] = useState(false);
  const [busy, setBusy] = useState(false);
  // One id per cart: a double-click or retry submits the same id and is recorded once.
  const requestId = useRef(newRequestId());
  const submitting = useRef(false);

  const lookup = useMemo(() => {
    const m = new Map<string, { variation: VariationView; product: CatalogueProduct }>();
    for (const p of catalogue.data ?? [])
      for (const v of p.variations) m.set(v.id, { variation: v, product: p });
    return m;
  }, [catalogue.data]);
  const inCart = useMemo(() => new Map(lines.map((l) => [l.variationId, l.qty])), [lines]);
  const itemCount = lines.reduce((n, l) => n + l.qty, 0);
  const customer: CustomerView | null = customers.data?.find((c) => c.id === customerId) ?? null;

  if (shift.loading || catalogue.loading || categories.loading || customers.loading)
    return <Loading label="Loading the till…" />;
  const err = shift.error ?? catalogue.error ?? categories.error ?? customers.error;
  if (err)
    return (
      <div className="p-6">
        <ErrorNote error={err} onRetry={catalogue.reload} />
      </div>
    );

  if (!shift.data) {
    return (
      <div className="p-6">
        <OpenShiftPanel intro="You need an open shift before selling, so cash-up knows what to expect in each drawer." />
      </div>
    );
  }

  const resetPayments = (why?: string) => {
    if (tenders.length && why) toast.warn(why);
    setTenders([]);
  };

  function addToCart(v: VariationView) {
    const existing = inCart.get(v.id) ?? 0;
    if (existing + 1 > v.stock && !settings.allowOversell) {
      toast.error(`Only ${v.stock} in stock.`);
      return;
    }
    setLines((ls) =>
      existing
        ? ls.map((l) => (l.variationId === v.id ? { ...l, qty: l.qty + 1 } : l))
        : [...ls, { variationId: v.id, qty: 1 }],
    );
    cartChanged();
  }

  /** Any change to the cart invalidates the discount check and the payments taken so far. */
  function cartChanged() {
    if (discount || tenders.length)
      toast.warn("Cart changed — discount and payments cleared. Add them again.");
    setDiscount(0);
    setTenders([]);
  }

  function clearSale() {
    setLines([]);
    setDiscount(0);
    setTenders([]);
    setCustomerId(null);
    requestId.current = newRequestId();
  }

  async function complete() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const { sale, duplicate } = await repo.recordSale(session, {
        requestId: requestId.current,
        saleCurrency: currency,
        lines,
        discount,
        customerId: customerId ?? undefined,
        payments: tenders.map(({ method, amount, reference }) => ({ method, amount, reference })),
      });
      if (duplicate)
        toast.warn(`Sale ${sale.receiptNo} was already recorded — showing it, not charging twice.`);
      else toast.ok(`Sale ${sale.receiptNo} completed.`);
      clearSale();
      router.push(`/sales/receipt/?id=${sale.id}&print=1`);
    } catch (e) {
      toast.error(errorMessage(e));
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 p-4 sm:p-6">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
        <ProductBrowser
          catalogue={catalogue.data ?? []}
          categories={categories.data ?? []}
          inCart={inCart}
          allowOversell={settings.allowOversell}
          onAdd={(v) => addToCart(v)}
        />
        <div id="current-sale" className="scroll-mt-4 lg:sticky lg:top-4">
          <CartPanel
            lines={lines}
            lookup={lookup}
            currency={currency}
            rate={settings.currentRate}
            role={user.role}
            discountLimitPct={settings.discountLimitPct[user.role]}
            discount={discount}
            tenders={tenders}
            customer={customer}
            allowOversell={settings.allowOversell}
            busy={busy}
            onCurrency={(c) => {
              if (c === currency) return;
              setCurrency(c);
              if (discount || tenders.length)
                toast.warn("Currency changed — discount and payments cleared.");
              setDiscount(0);
              setTenders([]);
            }}
            onQty={(id, qty) => {
              setLines((ls) => ls.map((l) => (l.variationId === id ? { ...l, qty } : l)));
              cartChanged();
            }}
            onRemove={(id) => {
              setLines((ls) => ls.filter((l) => l.variationId !== id));
              cartChanged();
            }}
            onDiscount={(d) => {
              setDiscount(d);
              resetPayments("Discount changed — payments cleared. Add them again.");
            }}
            onAddTender={(t) => setTenders((ts) => [...ts, { ...t, key: crypto.randomUUID() }])}
            onRemoveTender={(key) => setTenders((ts) => ts.filter((t) => t.key !== key))}
            onPickCustomer={() => setPickCustomer(true)}
            onComplete={complete}
            onClear={clearSale}
          />
        </div>
      </div>
      <p className="m-0 text-xs text-faint">
        Demo data — products, prices and rate are examples only.
      </p>
      {lines.length > 0 && (
        // Below the two-column layout the cart sits under the products; this keeps it one tap away.
        <a
          href="#current-sale"
          className="no-print sticky bottom-4 z-20 flex min-h-12 items-center justify-between gap-3 self-center rounded-full bg-gold px-6 font-semibold text-ink shadow-lg lg:hidden"
        >
          <span>
            {itemCount} {itemCount === 1 ? "item" : "items"} in this sale
          </span>
          <span aria-hidden>Go to sale ↓</span>
        </a>
      )}
      {pickCustomer && (
        <CustomerDialog
          customers={customers.data ?? []}
          currentId={customerId}
          onClose={() => setPickCustomer(false)}
          onPick={(c) => {
            setCustomerId(c?.id ?? null);
            setPickCustomer(false);
            if (tenders.some((t) => t.method === "credit"))
              resetPayments("Customer changed — payments cleared.");
          }}
        />
      )}
    </div>
  );
}

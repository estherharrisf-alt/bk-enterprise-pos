"use client";

import { useId, useMemo, useState } from "react";
import { Minus, Plus, Trash2, X } from "lucide-react";
import type { Currency, PaymentMethod, Role } from "@/lib/types";
import type { CatalogueProduct, CustomerView, VariationView } from "@/lib/data/views";
import {
  METHOD_LABEL,
  formatMoney,
  formatRate,
  methodCurrency,
  methodNeedsReference,
  parseAmount,
  toInputValue,
} from "@/lib/domain/money";
import {
  computeTotals,
  maxDiscount,
  percentDiscount,
  quickCash,
  settle,
  suggestTender,
  unitPriceFor,
  type TenderInput,
} from "@/lib/domain/sale";
import { Button, Dialog, Field, Segmented, TextInput, cx } from "@/components/ui";
import { ProductPicture } from "@/components/product-art";

export interface CartLine {
  variationId: string;
  qty: number;
}
export interface Tender extends TenderInput {
  key: string;
}

const METHODS: PaymentMethod[] = [
  "cash_usd",
  "cash_lrd",
  "orange_money",
  "mtn_momo",
  "card",
  "credit",
];

interface Props {
  lines: CartLine[];
  lookup: Map<string, { variation: VariationView; product: CatalogueProduct }>;
  currency: Currency;
  rate: number;
  role: Role;
  discountLimitPct: number;
  discount: number;
  tenders: Tender[];
  customer: CustomerView | null;
  allowOversell: boolean;
  busy: boolean;
  onCurrency: (c: Currency) => void;
  onQty: (variationId: string, qty: number) => void;
  onRemove: (variationId: string) => void;
  onDiscount: (d: number) => void;
  onAddTender: (t: TenderInput) => void;
  onRemoveTender: (key: string) => void;
  onPickCustomer: () => void;
  onComplete: () => void;
  onClear: () => void;
}

export function CartPanel(p: Props) {
  const cur = p.currency;
  const totals = useMemo(
    () =>
      computeTotals(p.lines, (id) => unitPriceFor(p.lookup.get(id)!.variation, cur), p.discount),
    [p.lines, p.lookup, cur, p.discount],
  );
  const settlement = settle(totals.total, cur, p.rate, p.tenders);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const empty = p.lines.length === 0;
  const canComplete = !empty && settlement.errors.length === 0 && !p.busy;

  return (
    <aside
      aria-label="Current sale"
      data-theme="light"
      className="on-paper flex min-w-0 flex-col gap-4 rounded-2xl border border-line-soft bg-paper p-5 text-ink-2 shadow-card"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-lg font-bold">Current sale</h2>
        <Segmented
          label="Sale currency"
          tone="paper"
          value={cur}
          onChange={p.onCurrency}
          options={[
            { value: "USD", label: "USD" },
            { value: "LRD", label: "LRD" },
          ]}
        />
      </div>

      <button
        type="button"
        onClick={p.onPickCustomer}
        className="min-h-11 rounded-lg border border-paper-border bg-paper-2 px-3 text-left text-sm hover:border-ink-muted"
      >
        Customer: <strong>{p.customer?.name ?? "Walk-in"}</strong> · change
      </button>

      {empty ? (
        <p className="m-0 rounded-lg border border-dashed border-paper-border p-4 text-center text-sm text-ink-muted">
          Cart is empty. Pick a product, size and colour, or scan a barcode.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0 text-sm" aria-label="Cart items">
          {totals.lines.map((l) => {
            const { variation: v, product } = p.lookup.get(l.variationId)!;
            const max = p.allowOversell ? 999 : v.stock;
            return (
              <li
                key={l.variationId}
                className="flex flex-col gap-1.5 border-b border-paper-line pb-3 last:border-0 last:pb-0"
              >
                <div className="flex justify-between gap-3">
                  <ProductPicture
                    product={product}
                    colour={v.colourHex}
                    colourName={v.colour}
                    className="size-12"
                    rounded="rounded-lg"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold">{product.name}</span>
                    <span className="text-xs text-ink-muted">
                      {v.size} · {v.colour} · {l.qty} × {formatMoney(l.unitPrice, cur)}
                    </span>
                  </div>
                  <span className="font-semibold whitespace-nowrap">
                    {formatMoney(l.lineTotal, cur)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-paper-border">
                    <button
                      type="button"
                      aria-label={`One fewer ${product.name} ${v.size} ${v.colour}`}
                      disabled={l.qty <= 1}
                      onClick={() => p.onQty(l.variationId, l.qty - 1)}
                      className="grid size-11 place-items-center disabled:text-paper-border"
                    >
                      <Minus className="size-4" aria-hidden />
                    </button>
                    <span className="w-8 text-center font-semibold" aria-label="Quantity">
                      {l.qty}
                    </span>
                    <button
                      type="button"
                      aria-label={`One more ${product.name} ${v.size} ${v.colour}`}
                      disabled={l.qty >= max}
                      onClick={() => p.onQty(l.variationId, l.qty + 1)}
                      className="grid size-11 place-items-center disabled:text-paper-border"
                    >
                      <Plus className="size-4" aria-hidden />
                    </button>
                  </div>
                  {l.qty >= v.stock && !p.allowOversell && (
                    <span className="text-xs text-warn-strong">All {v.stock} in stock</span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${product.name} ${v.size} ${v.colour}`}
                    onClick={() => p.onRemove(l.variationId)}
                    className="ml-auto grid size-11 place-items-center rounded-lg text-ink-muted hover:bg-paper-2 hover:text-bad-ink"
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-1.5 border-t border-paper-line pt-3 text-sm">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatMoney(totals.subtotal, cur)}</span>
        </div>
        <div className="flex items-center justify-between text-ink-muted">
          <button
            type="button"
            disabled={empty}
            onClick={() => setDiscountOpen(true)}
            className="min-h-11 text-left underline decoration-dotted underline-offset-4 disabled:no-underline"
          >
            Discount (within {p.role} limit of {p.discountLimitPct}%)
          </button>
          <span>{totals.discount > 0 ? `− ${formatMoney(totals.discount, cur)}` : "—"}</span>
        </div>
        <div className="flex justify-between pt-1.5 text-[22px] font-bold">
          <span>Total</span>
          <span>{formatMoney(totals.total, cur)}</span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs tracking-[0.08em] text-ink-muted uppercase">Payments</span>
        {settlement.tenders.map((t, i) => (
          <div
            key={p.tenders[i].key}
            className="flex items-center justify-between gap-2 rounded-lg bg-paper-2 py-1 pr-1 pl-3 text-sm"
          >
            <span className="min-w-0">
              {METHOD_LABEL[t.method]}
              {t.currency !== cur && (
                <>
                  {" "}
                  · {formatMoney(t.amount, t.currency)}{" "}
                  <span className="text-ink-muted">@ {formatRate(p.rate)}</span>
                </>
              )}
              {t.reference && <span className="text-ink-muted"> · Ref {t.reference}</span>}
            </span>
            <span className="flex items-center gap-1">
              <span className="font-semibold whitespace-nowrap">
                {formatMoney(t.amountInSaleCurrency, cur)}
              </span>
              <button
                type="button"
                aria-label={`Remove ${METHOD_LABEL[t.method]} payment`}
                onClick={() => p.onRemoveTender(p.tenders[i].key)}
                className="grid size-9 place-items-center rounded-md text-ink-muted hover:bg-paper hover:text-bad-ink"
              >
                <X className="size-4" aria-hidden />
              </button>
            </span>
          </div>
        ))}
        <div role="group" aria-label="Add a payment" className="grid grid-cols-3 gap-1.5">
          {METHODS.map((m) => (
            <button
              key={m}
              type="button"
              disabled={empty || settlement.due <= 0}
              onClick={() => setMethod(m)}
              className="min-h-11 rounded-lg border border-paper-border bg-paper text-[13px] hover:border-ink-2 disabled:text-ink-muted disabled:hover:border-paper-border"
            >
              {METHOD_LABEL[m]}
            </button>
          ))}
        </div>
      </div>

      <div
        aria-live="polite"
        className={cx(
          "flex items-center justify-between gap-3 rounded-lg p-3 text-sm",
          settlement.due > 0 ? "bg-warn-paper" : "bg-highlight",
        )}
      >
        <span>Paid {formatMoney(settlement.paid, cur)}</span>
        {settlement.due > 0 ? (
          <span className="font-bold text-warn-strong">
            Due: {formatMoney(settlement.due, cur)}
          </span>
        ) : (
          <span className="font-bold">Change: {formatMoney(settlement.change, cur)}</span>
        )}
      </div>
      {!empty && settlement.due <= 0 && settlement.errors.length > 0 && (
        <p role="alert" className="m-0 text-sm font-medium text-bad-ink">
          {settlement.errors[0]}
        </p>
      )}

      <Button variant="ink" size="xl" disabled={!canComplete} busy={p.busy} onClick={p.onComplete}>
        Complete sale &amp; print receipt
      </Button>
      {!empty && (
        <button
          type="button"
          onClick={p.onClear}
          className="min-h-11 self-center text-xs text-ink-muted underline underline-offset-2"
        >
          Clear sale
        </button>
      )}

      {method && (
        <TenderDialog
          method={method}
          saleCurrency={cur}
          rate={p.rate}
          due={settlement.due}
          customer={p.customer}
          onClose={() => setMethod(null)}
          onAdd={(t) => {
            p.onAddTender(t);
            setMethod(null);
          }}
          onPickCustomer={() => {
            setMethod(null);
            p.onPickCustomer();
          }}
        />
      )}
      {discountOpen && (
        <DiscountDialog
          subtotal={totals.subtotal}
          currency={cur}
          limitPct={p.discountLimitPct}
          current={p.discount}
          onClose={() => setDiscountOpen(false)}
          onApply={(d) => {
            p.onDiscount(d);
            setDiscountOpen(false);
          }}
        />
      )}
    </aside>
  );
}

function TenderDialog({
  method,
  saleCurrency,
  rate,
  due,
  customer,
  onClose,
  onAdd,
  onPickCustomer,
}: {
  method: PaymentMethod;
  saleCurrency: Currency;
  rate: number;
  due: number;
  customer: CustomerView | null;
  onClose: () => void;
  onAdd: (t: TenderInput) => void;
  onPickCustomer: () => void;
}) {
  const cur = methodCurrency(method, saleCurrency);
  const suggested = suggestTender(method, due, saleCurrency, rate);
  const [amount, setAmount] = useState(toInputValue(suggested, cur));
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const amountId = useId();
  const refId = useId();
  const needsRef = methodNeedsReference(method);
  const isCash = method === "cash_usd" || method === "cash_lrd";

  function add(value?: number) {
    const v = value ?? parseAmount(amount, cur);
    if (v === null || v <= 0) {
      setError(`Enter an amount in ${cur}${cur === "LRD" ? " (whole Liberian dollars)" : ""}.`);
      return;
    }
    if (needsRef && !reference.trim()) {
      setError("Enter the transaction reference.");
      return;
    }
    onAdd({ method, amount: v, reference: reference.trim() || undefined });
  }

  if (method === "credit" && !customer) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="Sell on credit"
        tone="paper"
        footer={
          <>
            <Button variant="paper" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="ink" onClick={onPickCustomer}>
              Choose customer
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm">
          Credit sales need a named customer with a credit limit. Choose the customer first.
        </p>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      tone="paper"
      title={`${METHOD_LABEL[method]} payment`}
      footer={
        <>
          <Button variant="paper" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ink" onClick={() => add()}>
            Add payment
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <p className="m-0 text-sm text-ink-muted">
          Due: <strong className="text-ink-2">{formatMoney(due, saleCurrency)}</strong>
          {cur !== saleCurrency && (
            <>
              {" "}
              = about {formatMoney(suggested, cur)} at 1 USD = {formatRate(rate)} LRD. Change is
              given in {saleCurrency}.
            </>
          )}
          {method === "credit" && customer && <> · on {customer.name}&apos;s account</>}
        </p>
        <Field tone="paper" label={`Amount (${cur})`} htmlFor={amountId} error={error}>
          <TextInput
            tone="paper"
            id={amountId}
            autoFocus
            inputMode={cur === "USD" ? "decimal" : "numeric"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-[52px] text-lg"
          />
        </Field>
        {isCash && (
          <div role="group" aria-label="Quick cash amounts" className="flex flex-wrap gap-2">
            <Button variant="paper" onClick={() => add(suggested)}>
              Exact {formatMoney(suggested, cur)}
            </Button>
            {quickCash(suggested, cur).map((v) => (
              <Button key={v} variant="paper" onClick={() => add(v)}>
                {formatMoney(v, cur)}
              </Button>
            ))}
          </div>
        )}
        {needsRef && (
          <Field
            tone="paper"
            label={method === "card" ? "Card slip / approval code" : "Wallet transaction reference"}
            htmlFor={refId}
            hint="Recorded only — no money is moved by this demo."
          >
            <TextInput
              tone="paper"
              id={refId}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={
                method === "orange_money"
                  ? "e.g. OM-77412"
                  : method === "mtn_momo"
                    ? "e.g. MM-30215"
                    : "e.g. 004521"
              }
            />
          </Field>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

function DiscountDialog({
  subtotal,
  currency,
  limitPct,
  current,
  onClose,
  onApply,
}: {
  subtotal: number;
  currency: Currency;
  limitPct: number;
  current: number;
  onClose: () => void;
  onApply: (d: number) => void;
}) {
  const max = maxDiscount(subtotal, limitPct);
  const [value, setValue] = useState(current ? toInputValue(current, currency) : "");
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  function apply(v: number | null) {
    if (v === null || v < 0) return setError(`Enter an amount in ${currency}.`);
    if (v > max)
      return setError(
        `Your limit is ${limitPct}% — at most ${formatMoney(max, currency)} on this sale.`,
      );
    onApply(v);
  }
  return (
    <Dialog
      open
      onClose={onClose}
      tone="paper"
      title="Discount"
      footer={
        <>
          <Button variant="paper" onClick={() => onApply(0)}>
            Remove discount
          </Button>
          <Button variant="ink" onClick={() => apply(parseAmount(value || "0", currency))}>
            Apply
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="m-0 text-sm text-ink-muted">
          Subtotal {formatMoney(subtotal, currency)}. Your limit is {limitPct}% (
          {formatMoney(max, currency)}).
        </p>
        <Field tone="paper" label={`Discount amount (${currency})`} htmlFor={id} error={error}>
          <TextInput
            tone="paper"
            id={id}
            autoFocus
            inputMode={currency === "USD" ? "decimal" : "numeric"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <div role="group" aria-label="Percentage discount" className="flex flex-wrap gap-2">
          {[2, 5, 10, 15, 20]
            .filter((p) => p <= limitPct)
            .map((pct) => (
              <Button
                key={pct}
                variant="paper"
                onClick={() => apply(percentDiscount(subtotal, pct))}
              >
                {pct}% · {formatMoney(percentDiscount(subtotal, pct), currency)}
              </Button>
            ))}
        </div>
      </div>
    </Dialog>
  );
}

import Image from "next/image";
import type { BusinessSettings } from "@/lib/types";
import type { SaleView } from "@/lib/data/views";
import { formatMoney, formatPlain, formatRate, METHOD_LABEL } from "@/lib/domain/money";
import { formatDateTime } from "@/lib/domain/time";
import { barcodeBars } from "@/lib/domain/barcode";

function Row({
  left,
  right,
  bold,
  big,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  bold?: boolean;
  big?: boolean;
}) {
  return (
    <div
      className={`flex justify-between gap-3 ${bold ? "font-bold" : ""} ${big ? "mt-1 text-base" : ""}`}
    >
      <span>{left}</span>
      <span className="text-right">{right}</span>
    </div>
  );
}

const Rule = () => <div className="border-t border-dashed border-black" />;

function Barcode({ value }: { value: string }) {
  const bars = barcodeBars(value);
  return (
    <svg
      viewBox={`0 0 ${bars.total + 20} 44`}
      width="100%"
      height="44"
      role="img"
      aria-label={`Barcode for receipt ${value}`}
      preserveAspectRatio="none"
    >
      <g fill="#000">
        {bars.map((b, i) => (
          <rect key={i} x={b.x + 10} y={0} width={b.w} height={44} />
        ))}
      </g>
    </svg>
  );
}

/**
 * 80mm thermal receipt (MVP §3.7). Monospace, black on white, logo in
 * grayscale. Sized at 302px ≈ 80mm at 96dpi; print CSS sets the page width.
 */
export function Receipt({
  sale,
  settings,
  tillLabel,
}: {
  sale: SaleView;
  settings: BusinessSettings;
  tillLabel?: string;
}) {
  const cur = sale.saleCurrency;
  return (
    <article
      aria-label={`Receipt ${sale.receiptNo}`}
      className="receipt mx-auto flex w-[302px] flex-col gap-3 bg-white px-[14px] py-5 font-mono text-[12px] leading-normal text-black"
    >
      <div className="flex flex-col items-center gap-1 text-center">
        <Image
          src="/bk-logo-192.jpg"
          alt="BK's Perfect Fit Collections logo"
          width={88}
          height={88}
          className="size-[88px] rounded-full object-cover grayscale contrast-125"
        />
        <h1 className="m-0 mt-1 font-display text-[19px] leading-tight font-bold">
          {settings.name}
        </h1>
        <div className="italic">{settings.slogan}</div>
        <div>{settings.address}</div>
        <div>Tel {settings.phones.join(" / ")}</div>
      </div>
      <Rule />
      <div className="flex flex-col">
        <Row left="Receipt" right={<strong>{sale.receiptNo}</strong>} />
        <Row left="Date" right={formatDateTime(sale.timestamp)} />
        <Row left="Cashier" right={`${sale.cashierName} · ${tillLabel ?? settings.till}`} />
        <Row left="Customer" right={sale.customerName ?? "Walk-in"} />
        <Row left="Sale currency" right={cur} />
        {cur === "LRD" || sale.payments.some((p) => p.currency !== cur) ? (
          <Row left="Rate" right={`1 USD = ${formatRate(sale.exchangeRate)}`} />
        ) : null}
      </div>
      <Rule />
      <div className="flex flex-col gap-2">
        {sale.items.map((i) => (
          <div key={i.id}>
            <div className="font-bold">{i.productName}</div>
            <Row
              left={`${i.size} / ${i.colour}  ${i.qty} x ${formatPlain(i.unitPrice, cur)}`}
              right={formatPlain(i.unitPrice * i.qty, cur)}
            />
          </div>
        ))}
      </div>
      <Rule />
      <div className="flex flex-col">
        <Row left="Subtotal" right={formatMoney(sale.subtotal, cur)} />
        {sale.discount > 0 && <Row left="Discount" right={`-${formatMoney(sale.discount, cur)}`} />}
        <Row left="TOTAL" right={formatMoney(sale.total, cur)} bold big />
      </div>
      <Rule />
      <div className="flex flex-col">
        {sale.payments.map((p) => (
          <div key={p.id}>
            <Row
              left={
                p.currency !== cur
                  ? `${METHOD_LABEL[p.method]} ${formatMoney(p.amount, p.currency)}`
                  : METHOD_LABEL[p.method]
              }
              right={formatMoney(p.amountInSaleCurrency, cur)}
            />
            {p.currency !== cur && (
              <div className="pl-3 text-[#333]">at 1 USD = {formatRate(p.rate)} LRD</div>
            )}
            {p.reference && <div className="pl-3 text-[#333]">Ref {p.reference}</div>}
            {p.method === "credit" && (
              <div className="pl-3 text-[#333]">On account — to be paid later</div>
            )}
          </div>
        ))}
        <div className="mt-1">
          <Row left="Paid" right={formatMoney(sale.paid, cur)} />
        </div>
        <Row left={`CHANGE (${cur})`} right={formatMoney(sale.change, cur)} bold />
      </div>
      <Rule />
      <div className="flex flex-col items-center gap-1.5 text-center">
        <Barcode value={sale.receiptNo} />
        <div>Scan for returns and exchanges</div>
        <div>{settings.returnPolicy}</div>
        <div className="mt-1 font-bold">{settings.receiptFooter}</div>
      </div>
    </article>
  );
}

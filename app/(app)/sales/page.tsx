"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import { Thumb, useCatalogueIndex } from "@/components/product-thumb";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import { Empty, ErrorNote, Loading, PageHeader, Pill, TableWrap, TextInput } from "@/components/ui";
import { formatMoney } from "@/lib/domain/money";
import { paymentLabel } from "@/lib/domain/metrics";
import { formatDateTime } from "@/lib/domain/time";
import { shortReceiptNo } from "@/lib/domain/sale";

export default function SalesHistoryPage() {
  const { can } = useAuthed();
  const dr = useDateRange("today");
  const pics = useCatalogueIndex();
  const [q, setQ] = useState("");
  const sales = useQuery(
    (r, s) => r.listSales(s, { range: dr.range }),
    [dr.range.from.getTime(), dr.range.to.getTime()],
  );

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (sales.data ?? []).filter(
      (x) =>
        !s ||
        x.receiptNo.toLowerCase().includes(s) ||
        (x.customerName ?? "walk-in").toLowerCase().includes(s) ||
        x.cashierName.toLowerCase().includes(s) ||
        x.items.some(
          (i) => i.productName.toLowerCase().includes(s) || i.sku.toLowerCase().includes(s),
        ),
    );
  }, [sales.data, q]);

  const totals = useMemo(() => {
    const t = { USD: 0, LRD: 0 };
    for (const s of rows) t[s.saleCurrency] += s.total;
    return t;
  }, [rows]);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      <PageHeader
        title="Sales history"
        subtitle={can("sales.view_all") ? "Every sale, by every cashier." : "Your own sales."}
        actions={<DateRangeControl {...dr} />}
      />
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-[260px] flex-1 flex-col gap-1.5">
          <label htmlFor="sales-search" className="text-[13px] text-fg-2">
            Search receipt, product, customer or cashier
          </label>
          <TextInput
            id="sales-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. BK-0043, Oxford, Mary"
          />
        </div>
        <p className="m-0 text-sm text-muted" aria-live="polite">
          {rows.length} sale{rows.length === 1 ? "" : "s"} · {formatMoney(totals.USD, "USD")} in USD
          sales · {formatMoney(totals.LRD, "LRD")} in LRD sales
        </p>
      </div>
      {sales.loading ? (
        <Loading />
      ) : sales.error ? (
        <ErrorNote error={sales.error} onRetry={sales.reload} />
      ) : rows.length === 0 ? (
        <Empty title="No sales in this period">
          Choose another date range or clear the search.
        </Empty>
      ) : (
        <TableWrap label="Sales">
          <thead>
            <tr>
              <th scope="col">Receipt</th>
              <th scope="col">Date &amp; time</th>
              <th scope="col">Items</th>
              <th scope="col" className="text-right">
                Total
              </th>
              <th scope="col">Payment</th>
              <th scope="col">Customer</th>
              <th scope="col">Cashier</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const units = s.items.reduce((a, i) => a + i.qty, 0);
              const credit = s.payments.some((p) => p.method === "credit");
              return (
                <tr key={s.id}>
                  <td className="font-semibold text-fg">
                    <Link
                      href={`/sales/receipt/?id=${s.id}`}
                      className="inline-flex min-h-11 items-center underline-offset-2 hover:underline"
                      title={s.receiptNo}
                    >
                      {shortReceiptNo(s.receiptNo)}
                    </Link>
                    {s.returnIds.length > 0 && (
                      <Pill tone="warn" className="ml-2">
                        Return
                      </Pill>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDateTime(s.timestamp)}</td>
                  <td>
                    <span className="flex items-center gap-3">
                      <span className="flex shrink-0 -space-x-3">
                        {[...new Map(s.items.map((i) => [i.variationId, i])).values()]
                          .slice(0, 3)
                          .map((i) => (
                            <Thumb
                              key={i.variationId}
                              index={pics}
                              variationId={i.variationId}
                              className="size-9 ring-2 ring-panel"
                            />
                          ))}
                      </span>
                      <span>
                        {units} item{units === 1 ? "" : "s"} ·{" "}
                        {[...new Set(s.items.map((i) => i.productName))].join(", ")}
                      </span>
                    </span>
                  </td>
                  <td className="text-right font-semibold whitespace-nowrap text-fg">
                    {formatMoney(s.total, s.saleCurrency)}
                  </td>
                  <td className={credit ? "text-xs text-warn" : "text-xs text-muted"}>
                    {paymentLabel(
                      s.payments.map((p) => p.method),
                      s.customerName,
                    )}
                  </td>
                  <td className="text-muted">{s.customerName ?? "Walk-in"}</td>
                  <td className="text-muted">{s.cashierName}</td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
    </div>
  );
}

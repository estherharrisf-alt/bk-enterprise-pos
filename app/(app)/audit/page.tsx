"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { formatDateTime, inRange } from "@/lib/domain/time";
import { useQuery } from "@/lib/state/app-state";
import { DateRangeControl, useDateRange } from "@/components/date-range";
import {
  Empty,
  ErrorNote,
  Loading,
  PageHeader,
  Select,
  TableWrap,
  TextInput,
} from "@/components/ui";

/** "sale.recorded" → "Sale"; the area of the shop an entry belongs to. */
const area = (action: string) => {
  const a = action.split(".")[0];
  return a.charAt(0).toUpperCase() + a.slice(1);
};

const PAGE = 200;

export default function AuditPage() {
  const audit = useQuery((r, s) => r.listAudit(s), []);
  const dr = useDateRange("month");
  const [user, setUser] = useState("all");
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);

  const users = useMemo(
    () => [...new Set((audit.data ?? []).map((a) => a.userName))].sort(),
    [audit.data],
  );
  const kinds = useMemo(
    () => [...new Set((audit.data ?? []).map((a) => area(a.action)))].sort(),
    [audit.data],
  );
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (audit.data ?? []).filter(
      (a) =>
        inRange(a.timestamp, dr.range) &&
        (user === "all" || a.userName === user) &&
        (kind === "all" || area(a.action) === kind) &&
        (!term || a.detail.toLowerCase().includes(term) || a.action.includes(term)),
    );
  }, [audit.data, dr.range, user, kind, q]);

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Audit log"
        subtitle="Who did what and when. Entries cannot be edited or deleted from the app."
      />
      <div className="flex flex-wrap items-end gap-3">
        <DateRangeControl {...dr} />
        <label className="flex flex-col gap-1 text-xs text-muted">
          Person
          <Select value={user} onChange={(e) => setUser(e.target.value)} className="min-w-40">
            <option value="all">Everyone</option>
            {users.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Area
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="min-w-40">
            <option value="all">Everything</option>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Select>
        </label>
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Search the audit log</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint"
            aria-hidden
          />
          <TextInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search details, e.g. a receipt or SKU"
            className="pl-10"
          />
        </label>
      </div>
      {audit.error ? (
        <ErrorNote error={audit.error} onRetry={audit.reload} />
      ) : !audit.data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty title="Nothing logged for these filters" />
      ) : (
        <>
          <TableWrap label="Audit log">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, shown).map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap text-muted">{formatDateTime(a.timestamp)}</td>
                  <td className="whitespace-nowrap">{a.userName}</td>
                  <td className="whitespace-nowrap font-mono text-xs text-accent">{a.action}</td>
                  <td className="text-fg-2">{a.detail}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
            Showing {Math.min(shown, list.length)} of {list.length}.
            {shown < list.length && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="min-h-11 rounded-lg border border-line px-4 text-fg hover:border-accent"
              >
                Show more
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

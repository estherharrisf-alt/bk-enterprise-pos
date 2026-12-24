"use client";

import { useId, useState } from "react";
import type { Category, Role } from "@/lib/types";
import type { PublicUser } from "@/lib/data/views";
import { formatRate, parseRate } from "@/lib/domain/money";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { formatDateTime } from "@/lib/domain/time";
import { useAuthed, useQuery } from "@/lib/state/app-state";
import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorNote,
  Field,
  Loading,
  PageHeader,
  Panel,
  PanelTitle,
  Pill,
  TableWrap,
  TextArea,
  TextInput,
  errorMessage,
  useToast,
} from "@/components/ui";

function useSaver() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      toast.ok(ok);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, run };
}

/* ───────── exchange rate ───────── */

function RateSection() {
  const { repo, session, settings } = useAuthed();
  const rates = useQuery((r, s) => r.listExchangeRates(s), []);
  const id = useId();
  const [value, setValue] = useState(formatRate(settings.currentRate).replace(/,/g, ""));
  const [confirm, setConfirm] = useState<number | null>(null);
  const s = useSaver();
  return (
    <Panel>
      <PanelTitle>Exchange rate</PanelTitle>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="LRD for 1 USD" htmlFor={id} className="w-48">
          <TextInput
            id={id}
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <Button
          variant="gold"
          onClick={() => {
            const r = parseRate(value);
            if (!r) return s.setError("Enter a rate like 185.00.");
            if (r === settings.currentRate) return s.setError("That is already the rate in force.");
            s.setError(null);
            setConfirm(r);
          }}
        >
          Set new rate
        </Button>
        <p className="m-0 text-sm text-muted">
          In force now: 1 USD = {formatRate(settings.currentRate)} LRD
        </p>
      </div>
      {s.error && (
        <div className="mt-3">
          <ErrorNote error={s.error} />
        </div>
      )}
      <p className="mt-3 mb-4 text-xs text-faint">
        New sales use the new rate. Every past sale keeps the rate stored on it, so old receipts and
        reports do not change.
      </p>
      {rates.data ? (
        <TableWrap label="Rate history" narrow className="max-w-2xl">
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col" className="text-right">
                1 USD =
              </th>
              <th scope="col">Set by</th>
            </tr>
          </thead>
          <tbody>
            {rates.data.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-muted">{formatDateTime(r.effectiveAt)}</td>
                <td className="text-right tabular-nums">{formatRate(r.usdToLrd)} LRD</td>
                <td>{r.setByName}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : (
        <Loading />
      )}
      <ConfirmDialog
        open={confirm !== null}
        title="Change the exchange rate?"
        confirmLabel={`Use ${confirm ? formatRate(confirm) : ""}`}
        busy={s.busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (confirm === null) return;
          const ok = await s.run(
            () => repo.setExchangeRate(session, confirm),
            `Rate set to ${formatRate(confirm)} LRD per USD.`,
          );
          if (ok) setConfirm(null);
        }}
      >
        From now on 1 USD = {confirm ? formatRate(confirm) : ""} LRD for new sales and conversions.
        Past sales keep their own rate.
      </ConfirmDialog>
    </Panel>
  );
}

/* ───────── business details & receipt ───────── */

function BusinessSection() {
  const { repo, session, settings } = useAuthed();
  const ids = {
    name: useId(),
    slogan: useId(),
    address: useId(),
    p1: useId(),
    p2: useId(),
    footer: useId(),
    policy: useId(),
  };
  const [f, setF] = useState({
    name: settings.name,
    slogan: settings.slogan,
    address: settings.address,
    phone1: settings.phones[0] ?? "",
    phone2: settings.phones[1] ?? "",
    receiptFooter: settings.receiptFooter,
    returnPolicy: settings.returnPolicy,
  });
  const s = useSaver();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Panel>
      <PanelTitle>Business details and receipt</PanelTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Business name" htmlFor={ids.name}>
          <TextInput id={ids.name} value={f.name} onChange={set("name")} />
        </Field>
        <Field label="Slogan" htmlFor={ids.slogan}>
          <TextInput id={ids.slogan} value={f.slogan} onChange={set("slogan")} />
        </Field>
        <Field label="Address" htmlFor={ids.address} className="sm:col-span-2">
          <TextInput id={ids.address} value={f.address} onChange={set("address")} />
        </Field>
        <Field label="Phone 1" htmlFor={ids.p1}>
          <TextInput id={ids.p1} inputMode="tel" value={f.phone1} onChange={set("phone1")} />
        </Field>
        <Field label="Phone 2" htmlFor={ids.p2}>
          <TextInput id={ids.p2} inputMode="tel" value={f.phone2} onChange={set("phone2")} />
        </Field>
        <Field
          label="Return policy (printed on receipts)"
          htmlFor={ids.policy}
          hint="Still a placeholder: replace it with the shop's real policy."
        >
          <TextArea
            id={ids.policy}
            rows={3}
            value={f.returnPolicy}
            onChange={set("returnPolicy")}
          />
        </Field>
        <Field label="Receipt footer" htmlFor={ids.footer}>
          <TextArea
            id={ids.footer}
            rows={3}
            value={f.receiptFooter}
            onChange={set("receiptFooter")}
          />
        </Field>
      </div>
      {s.error && (
        <div className="mt-4">
          <ErrorNote error={s.error} />
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <Button
          variant="gold"
          busy={s.busy}
          onClick={() =>
            s.run(
              () =>
                repo.updateSettings(session, {
                  name: f.name,
                  slogan: f.slogan,
                  address: f.address,
                  phones: [f.phone1, f.phone2].map((p) => p.trim()).filter(Boolean),
                  receiptFooter: f.receiptFooter,
                  returnPolicy: f.returnPolicy,
                }),
              "Business details saved.",
            )
          }
        >
          Save details
        </Button>
      </div>
    </Panel>
  );
}

/* ───────── selling rules ───────── */

function RulesSection() {
  const { repo, session, settings } = useAuthed();
  const [limits, setLimits] = useState({
    cashier: String(settings.discountLimitPct.cashier),
    manager: String(settings.discountLimitPct.manager),
  });
  const [oversell, setOversell] = useState(settings.allowOversell);
  const s = useSaver();
  return (
    <Panel>
      <PanelTitle>Selling rules</PanelTitle>
      <div className="grid gap-4 sm:grid-cols-3">
        {(["cashier", "manager"] as const).map((role) => (
          <Field
            key={role}
            label={`Largest discount · ${ROLE_LABEL[role]} (%)`}
            htmlFor={`limit-${role}`}
          >
            <TextInput
              id={`limit-${role}`}
              inputMode="numeric"
              value={limits[role]}
              onChange={(e) =>
                setLimits((l) => ({ ...l, [role]: e.target.value.replace(/\D/g, "") }))
              }
            />
          </Field>
        ))}
        <div className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Owner</span>
          <span className="text-muted">No discount limit.</span>
        </div>
      </div>
      <label className="mt-5 flex items-start gap-3 rounded-xl border border-line p-4">
        <input
          type="checkbox"
          checked={oversell}
          onChange={(e) => setOversell(e.target.checked)}
          className="mt-0.5 size-5 accent-[var(--color-accent)]"
        />
        <span className="text-sm">
          <span className="font-semibold">Allow selling more than the stock on record</span>
          <span className="block text-muted">
            Off by default. Turn on only if goods are often on the shelf before they are received;
            stock can then go below zero until it is corrected.
          </span>
        </span>
      </label>
      {s.error && (
        <div className="mt-4">
          <ErrorNote error={s.error} />
        </div>
      )}
      <div className="mt-4 flex justify-end">
        <Button
          variant="gold"
          busy={s.busy}
          onClick={() =>
            s.run(
              () =>
                repo.updateSettings(session, {
                  allowOversell: oversell,
                  discountLimitPct: {
                    ...settings.discountLimitPct,
                    cashier: Number(limits.cashier || "0"),
                    manager: Number(limits.manager || "0"),
                    owner: 100,
                  } as Record<Role, number>,
                }),
              "Selling rules saved.",
            )
          }
        >
          Save rules
        </Button>
      </div>
    </Panel>
  );
}

/* ───────── users ───────── */

function PinDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const { repo, session } = useAuthed();
  const id = useId();
  const [pin, setPin] = useState("");
  const s = useSaver();
  return (
    <Dialog
      open
      onClose={onClose}
      title={`New PIN for ${user.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="gold"
            busy={s.busy}
            onClick={async () => {
              if (await s.run(() => repo.resetUserPin(session, user.id, pin), "PIN changed."))
                onClose();
            }}
          >
            Set PIN
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="New PIN (4 to 6 digits)" htmlFor={id}>
          <TextInput
            id={id}
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </Field>
        <p className="m-0 text-xs text-faint">
          Demo only: PINs are kept in this browser and are not real security. Reset demo restores
          1234.
        </p>
        {s.error && <ErrorNote error={s.error} />}
      </div>
    </Dialog>
  );
}

function UsersSection() {
  const { repo, session, user: me } = useAuthed();
  const users = useQuery((r, s) => r.listUsers(s), []);
  const [pinFor, setPinFor] = useState<PublicUser | null>(null);
  const s = useSaver();
  return (
    <Panel>
      <PanelTitle>Staff</PanelTitle>
      {s.error && (
        <div className="mb-3">
          <ErrorNote error={s.error} />
        </div>
      )}
      {!users.data ? (
        <Loading />
      ) : (
        <TableWrap label="Staff">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Username</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.data.map((u) => (
              <tr key={u.id}>
                <td className="font-semibold text-fg">{u.name}</td>
                <td className="text-muted">{u.username}</td>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>{u.active ? <Pill tone="ok">Active</Pill> : <Pill>Disabled</Pill>}</td>
                <td>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setPinFor(u)}>
                      Reset PIN
                    </Button>
                    {u.id !== me.id && (
                      <Button
                        variant="outline"
                        size="sm"
                        busy={s.busy}
                        onClick={() =>
                          s.run(
                            () => repo.setUserActive(session, u.id, !u.active),
                            u.active
                              ? `${u.name} can no longer sign in.`
                              : `${u.name} can sign in again.`,
                          )
                        }
                      >
                        {u.active ? "Disable" : "Enable"}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      {pinFor && <PinDialog user={pinFor} onClose={() => setPinFor(null)} />}
    </Panel>
  );
}

/* ───────── categories ───────── */

function CategoryRow({ c }: { c: Category }) {
  const { repo, session } = useAuthed();
  const [name, setName] = useState(c.name);
  const s = useSaver();
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-line-soft py-2 last:border-0">
      <TextInput
        aria-label={`Name of category ${c.name}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="min-h-11 max-w-xs"
      />
      <Button
        variant="ghost"
        size="sm"
        busy={s.busy}
        disabled={name.trim() === c.name}
        onClick={() => s.run(() => repo.renameCategory(session, c.id, name), "Category renamed.")}
      >
        Rename
      </Button>
      {s.error && <span className="text-sm text-bad">{s.error}</span>}
    </li>
  );
}

function CategoriesSection() {
  const { repo, session } = useAuthed();
  const categories = useQuery((r) => r.listCategories(), []);
  const [name, setName] = useState("");
  const id = useId();
  const s = useSaver();
  return (
    <Panel>
      <PanelTitle>Categories</PanelTitle>
      {categories.data ? (
        <ul className="m-0 mb-4 list-none p-0">
          {categories.data.map((c) => (
            <CategoryRow key={`${c.id}-${c.name}`} c={c} />
          ))}
        </ul>
      ) : (
        <Loading />
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="New category" htmlFor={id} className="max-w-xs flex-1">
          <TextInput id={id} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button
          variant="outline-accent"
          busy={s.busy}
          onClick={async () => {
            if (
              await s.run(() => repo.addCategory(session, name), `Category “${name.trim()}” added.`)
            )
              setName("");
          }}
        >
          Add category
        </Button>
      </div>
      {s.error && (
        <div className="mt-3">
          <ErrorNote error={s.error} />
        </div>
      )}
    </Panel>
  );
}

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-6 p-4 sm:p-8">
      <PageHeader
        title="Settings"
        subtitle="Owner only. Every change here is written to the audit log."
      />
      <RateSection />
      <RulesSection />
      <BusinessSection />
      <UsersSection />
      <CategoriesSection />
    </div>
  );
}

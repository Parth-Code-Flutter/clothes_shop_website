"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import type { InventoryHistoryEntry, InventoryKind } from "@/features/admin/data/inventory";
import { deleteStockMovementAction } from "@/features/admin/inventory/actions";
import { useToast } from "@/features/admin/components/admin-toast";
import { buttonClass, inputClass } from "@/features/admin/components/ui";
import { formatDateTime, formatRelative } from "@/features/admin/lib/format";
import { cn } from "@/lib/utils";

const KIND: Record<InventoryKind, { label: string; className: string }> = {
  received: { label: "Received", className: "bg-adm-success-soft text-adm-success" },
  adjusted: { label: "Adjusted", className: "bg-adm-accent-soft text-adm-accent" },
  removed: { label: "Removed", className: "bg-adm-danger-soft text-adm-danger" },
  sold: { label: "Sold", className: "bg-adm-surface-muted text-adm-ink-soft" },
};

const VISIBLE = 40;

function signed(delta: number) {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

export function InventoryHistory({ entries }: { entries: InventoryHistoryEntry[] }) {
  const router = useRouter();
  const [toast, showToast] = useToast();
  const [pending, startTransition] = useTransition();
  const [productId, setProductId] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const onPick = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (!id) return;
      setProductId(id);
      setOpenId(null);
      document.getElementById("inventory-history")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener("hb-inventory-history", onPick);
    return () => window.removeEventListener("hb-inventory-history", onPick);
  }, []);

  const products = useMemo(() => {
    const seen = new Map<string, string>();
    for (const entry of entries) seen.set(entry.productId, entry.productName);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [entries]);

  const activeId = productId !== "all" && products.some(([id]) => id === productId) ? productId : "all";
  const filtered = activeId === "all" ? entries : entries.filter((entry) => entry.productId === activeId);
  const visible = filtered.slice(0, VISIBLE);

  const remove = (id: string) => {
    if (!window.confirm("Remove this entry and reverse its stock change?")) return;
    setDeletingId(id);
    startTransition(async () => {
      const result = await deleteStockMovementAction(id);
      setDeletingId(null);
      if (!result.ok) {
        showToast(result.message, "error");
        return;
      }
      if (openId === id) setOpenId(null);
      showToast(result.message);
      router.refresh();
    });
  };

  return (
    <section id="inventory-history" className="scroll-mt-24 overflow-hidden rounded-[14px] border border-adm-line bg-adm-surface shadow-[0_1px_2px_rgb(0_0_0/0.04),0_1px_0_rgb(255_255_255/0.03)_inset]">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-adm-line px-4 py-4 sm:px-5">
        <div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Inventory history</h2>
          <p className="mt-1 text-[13px] text-adm-ink-soft">
            Stock received, adjusted, or removed this session, plus sales from the last 14 days.
            {filtered.length > VISIBLE ? ` Showing the latest ${VISIBLE} of ${filtered.length}.` : ` ${filtered.length} ${filtered.length === 1 ? "entry" : "entries"}.`}
          </p>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-adm-ink-soft">
          Product
          <select value={activeId} onChange={(event) => { setProductId(event.target.value); setOpenId(null); }} className={cn(inputClass, "h-8 w-48")}>
            <option value="all">All products</option>
            {products.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </header>

      {visible.length === 0 ? (
        <p className="px-5 py-10 text-center text-[13px] text-adm-ink-faint">
          {activeId === "all" ? "No stock changes yet. Add stock to start a history." : "No stock changes for this product yet."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-adm-line text-[12px] text-adm-ink-faint">
                <th scope="col" className="py-2.5 pr-3 pl-5 font-medium">When</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Product</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Size</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Change</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Before</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">After</th>
                <th scope="col" className="py-2.5 pr-5 pl-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-adm-line">
              {visible.map((entry) => {
                const kind = KIND[entry.kind];
                const selected = openId === entry.id;
                return (
                  <Fragment key={entry.id}>
                    <tr
                      className={cn("cursor-pointer transition-colors hover:bg-adm-surface-muted/40", selected && "bg-adm-surface-muted/60")}
                      onClick={() => setOpenId(selected ? null : entry.id)}
                    >
                      <td className="py-3 pr-3 pl-5 whitespace-nowrap text-adm-ink-soft">{formatRelative(entry.at)}</td>
                      <td className="max-w-[220px] px-3 py-3">
                        <span className="block truncate font-medium">{entry.productName}</span>
                        <span className="block text-[12px] text-adm-ink-faint">{entry.sku}</span>
                      </td>
                      <td className="px-3 py-3 font-medium">{entry.size}</td>
                      <td className="px-3 py-3">
                        <span className={cn("inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[12px] font-medium", kind.className)}>
                          {kind.label}
                          <span className="tabular-nums">{signed(entry.delta)}</span>
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{entry.before ?? "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{entry.after ?? "—"}</td>
                      <td className="py-3 pr-5 pl-3">
                        <span className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate text-adm-ink-soft">{entry.note || "—"}</span>
                          {entry.canDelete ? (
                            <button
                              type="button"
                              aria-label={`Remove history entry for ${entry.productName} ${entry.size}`}
                              disabled={pending}
                              onClick={(event) => {
                                event.stopPropagation();
                                remove(entry.id);
                              }}
                              className={cn(buttonClass.ghost, "size-8 shrink-0 px-0 text-adm-ink-faint hover:text-adm-danger")}
                            >
                              {deletingId === entry.id ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />}
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                    {selected ? (
                      <tr className="bg-adm-surface-muted/50">
                        <td colSpan={7} className="px-5 py-4">
                          <dl className="grid gap-4 sm:grid-cols-4">
                            <div>
                              <dt className="text-[11px] font-semibold tracking-[0.06em] text-adm-ink-faint uppercase">When</dt>
                              <dd className="mt-1 text-[13px]">{formatDateTime(entry.at)}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] font-semibold tracking-[0.06em] text-adm-ink-faint uppercase">By</dt>
                              <dd className="mt-1 text-[13px]">{entry.by}</dd>
                            </div>
                            <div>
                              <dt className="text-[11px] font-semibold tracking-[0.06em] text-adm-ink-faint uppercase">Stock</dt>
                              <dd className="mt-1 text-[13px] tabular-nums">
                                {entry.before === null ? "No snapshot for this sale" : `${entry.before} → ${entry.after} (${signed(entry.delta)})`}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-[11px] font-semibold tracking-[0.06em] text-adm-ink-faint uppercase">Details</dt>
                              <dd className="mt-1 text-[13px]">
                                <Link href={entry.href} className="font-medium text-adm-accent hover:underline">
                                  {entry.kind === "sold" ? entry.note : "Open product"}
                                </Link>
                                {entry.note && entry.kind !== "sold" ? <span className="mt-1 block text-adm-ink-soft">{entry.note}</span> : null}
                              </dd>
                            </div>
                          </dl>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {toast}
    </section>
  );
}

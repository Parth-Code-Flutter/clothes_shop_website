"use client";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, Plus, X } from "lucide-react";
import { addStockAction } from "@/features/admin/inventory/actions";
import { useToast } from "@/features/admin/components/admin-toast";
import { Field, buttonClass, inputClass } from "@/features/admin/components/ui";
import { cn } from "@/lib/utils";

export type StockProductOption = {
  id: string;
  name: string;
  sku: string;
  sizes: string[];
  stock: Record<string, number>;
};

/** Theme colors live on `[data-admin]`. A portal to `document.body` leaves the dialog unstyled and see-through. */
function AdminPortal({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setNode(document.querySelector("[data-admin]") ?? document.body);
  }, []);
  if (!node) return null;
  return createPortal(children, node);
}

export function AddStockButton({ products }: { products: StockProductOption[] }) {
  const [open, setOpen] = useState(false);
  const [toast, showToast] = useToast();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClass.primary}>
        <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
        Add stock
      </button>
      <AdminPortal>
        {open ? (
          <AddStockDialog
            products={products}
            onClose={() => setOpen(false)}
            onSaved={(message) => {
              setOpen(false);
              showToast(message);
            }}
          />
        ) : null}
        {toast}
      </AdminPortal>
    </>
  );
}

function AddStockDialog({ products, onClose, onSaved }: { products: StockProductOption[]; onClose: () => void; onSaved: (message: string) => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [size, setSize] = useState(products[0]?.sizes[0] ?? "");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle ? products.filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(needle)) : products;
    return list.slice(0, 8);
  }, [products, query]);

  const product = products.find((item) => item.id === productId) ?? null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const choose = (next: StockProductOption) => {
    setProductId(next.id);
    setSize(next.sizes[0] ?? "");
    setQuery("");
    setError(null);
  };

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const result = await addStockAction({ productId, size, quantity: Number(quantity), note });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.refresh();
      onSaved(result.message);
    });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-4 sm:items-center">
      <button type="button" aria-label="Close add stock" className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="add-stock-title" className="relative z-10 flex max-h-[min(640px,calc(100dvh-2rem))] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-xl border border-adm-line bg-adm-surface p-5 text-adm-ink shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="add-stock-title" className="text-[16px] font-semibold tracking-[-0.01em]">
              Add stock
            </h2>
            <p className="mt-1 text-[13px] text-adm-ink-soft">Receive units into a size. The new count shows in the list and in history.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={cn(buttonClass.ghost, "size-8 px-0")}>
            <X className="size-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <Field label="Product" htmlFor="add-stock-search" hint={product ? `${product.sku} · ${product.sizes.map((item) => `${item} ${product.stock[item] ?? 0}`).join(" · ")}` : "Search by name or SKU"}>
          <input
            id="add-stock-search"
            value={query}
            placeholder={product ? `Selected: ${product.name}` : "Search products"}
            onChange={(event) => setQuery(event.target.value)}
            className={inputClass}
            autoComplete="off"
          />
        </Field>
        {query.trim() ? (
          <ul className="max-h-40 overflow-y-auto rounded-lg border border-adm-line">
            {matches.length === 0 ? (
              <li className="px-3 py-2 text-[13px] text-adm-ink-faint">No matching product</li>
            ) : (
              matches.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => choose(item)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] hover:bg-adm-surface-muted">
                    <span className="min-w-0 truncate font-medium">{item.name}</span>
                    <span className="shrink-0 text-adm-ink-faint">{item.sku}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Size" htmlFor="add-stock-size">
            <select
              id="add-stock-size"
              value={size}
              onChange={(event) => setSize(event.target.value)}
              className={inputClass}
              disabled={!product}
            >
              {(product?.sizes ?? []).map((item) => (
                <option key={item} value={item}>
                  {item} · {product?.stock[item] ?? 0} in stock
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantity" htmlFor="add-stock-qty" hint="Units to add">
            <input
              id="add-stock-qty"
              inputMode="numeric"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value.replace(/[^\d]/g, "").slice(0, 5))}
              className={inputClass}
            />
          </Field>
        </div>

        <Field label="Note" htmlFor="add-stock-note" hint="Optional. Shown on the history entry.">
          <input id="add-stock-note" value={note} maxLength={160} placeholder="Supplier delivery" onChange={(event) => setNote(event.target.value)} className={inputClass} />
        </Field>

        {error ? <p className="text-[13px] text-adm-danger">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClass.secondary} disabled={pending}>
            Cancel
          </button>
          <button type="button" onClick={submit} className={buttonClass.primary} disabled={pending || !product}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Add stock
          </button>
        </div>
      </div>
    </div>
  );
}

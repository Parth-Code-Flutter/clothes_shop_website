"use server";

import { requireAdmin } from "@/features/admin/auth/dal";
import { inventoryStore, type StockChange } from "@/features/admin/data/inventory";
import { getAdminProducts } from "@/features/admin/data/products";

export type StockSaveResult = { ok: boolean; persisted: boolean; message: string };

const MAX_STOCK = 99_999;

export async function saveStockAction(changes: StockChange[]): Promise<StockSaveResult> {
  const session = await requireAdmin();
  if (!Array.isArray(changes) || changes.length === 0) return { ok: false, persisted: false, message: "Nothing to save." };
  if (changes.length > 500) return { ok: false, persisted: false, message: "Save at most 500 sizes at a time." };

  const products = new Map(getAdminProducts().map((product) => [product.id, product]));
  const valid: StockChange[] = [];
  for (const change of changes) {
    const product = products.get(String(change?.productId));
    const stock = Number(change?.stock);
    if (!product || !product.sizes.includes(String(change.size))) return { ok: false, persisted: false, message: "One of the products or sizes no longer exists. Reload and try again." };
    if (!Number.isInteger(stock) || stock < 0 || stock > MAX_STOCK) return { ok: false, persisted: false, message: `Stock must be a whole number from 0 to ${MAX_STOCK.toLocaleString("en-IN")}.` };
    valid.push({ productId: product.id, size: String(change.size), stock });
  }

  await inventoryStore.setStock(valid, session.name);
  const label = valid.length === 1 ? "1 size" : `${valid.length} sizes`;
  return { ok: true, persisted: true, message: `Stock updated for ${label}.` };
}

export type StockAddInput = { productId: string; size: string; quantity: number; note: string };

export async function addStockAction(input: StockAddInput): Promise<StockSaveResult> {
  const session = await requireAdmin();
  const product = getAdminProducts().find((item) => item.id === String(input?.productId));
  const size = String(input?.size ?? "");
  const quantity = Number(input?.quantity);
  const note = String(input?.note ?? "").trim().slice(0, 160);
  if (!product || !product.sizes.includes(size)) return { ok: false, persisted: false, message: "Choose a product and a size that exist." };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_STOCK) {
    return { ok: false, persisted: false, message: `Quantity must be a whole number from 1 to ${MAX_STOCK.toLocaleString("en-IN")}.` };
  }
  await inventoryStore.receive({ productId: product.id, size, quantity, note, by: session.name });
  return { ok: true, persisted: true, message: `Added ${quantity.toLocaleString("en-IN")} to ${product.name} (${size}).` };
}

export async function deleteStockMovementAction(id: string): Promise<StockSaveResult> {
  await requireAdmin();
  if (!id.startsWith("mov_")) return { ok: false, persisted: false, message: "Sales history can't be removed." };
  const result = await inventoryStore.removeMovement(id);
  if (!result.ok) return { ok: false, persisted: false, message: "That history entry is already gone." };
  return { ok: true, persisted: true, message: "History entry removed and the stock change reversed." };
}
